//! Tells the person an agent needs them while the window is in the background. The page decides
//! when and sends one short title and body; notifications go through the notification plugin's
//! Rust side, so the webview holds no `notification:` grant.
//!
//! On the desktop, tauri-plugin-notification 2.4 answers every permission question with
//! "granted" and drops most delivery errors, so these commands claim no permission state: they
//! say only whether the plugin loaded, and a sent notification is one the system was handed.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use serde::Serialize;
use tauri::{AppHandle, Manager, UserAttentionType};

use crate::MAIN_WINDOW_LABEL;

/// A notification line longer than this is cut: the page sends an agent and a folder name.
const MAX_LINE_CHARS: usize = 160;

/// The notification plugin without the script it injects into every page. That script replaces
/// `window.Notification` and, at each page load, calls the plugin's `is_permission_granted`,
/// which the window's capability refuses, leaving a rejected promise. The page never uses the
/// web Notification API, so the plugin keeps its Rust side only: its setup still manages the
/// state `attention_notify` reads, and its page commands are not routed at all.
#[cfg(desktop)]
pub struct NotificationWithoutPageScript<R: tauri::Runtime>(tauri::plugin::TauriPlugin<R>);

#[cfg(desktop)]
pub fn notification_plugin<R: tauri::Runtime>() -> NotificationWithoutPageScript<R> {
    NotificationWithoutPageScript(tauri_plugin_notification::init())
}

#[cfg(desktop)]
use tauri::plugin::Plugin;

#[cfg(desktop)]
impl<R: tauri::Runtime> Plugin<R> for NotificationWithoutPageScript<R> {
    fn name(&self) -> &'static str {
        self.0.name()
    }

    fn initialize(
        &mut self,
        app: &AppHandle<R>,
        config: serde_json::Value,
    ) -> Result<(), Box<dyn std::error::Error>> {
        self.0.initialize(app, config)
    }

    /// `initialization_script_2` defaults to this one, so neither form injects anything.
    fn initialization_script(&self) -> Option<String> {
        None
    }

    fn on_event(&mut self, app: &AppHandle<R>, event: &tauri::RunEvent) {
        self.0.on_event(app, event);
    }

    /// The page reaches notifications only through `attention_notify`.
    fn extend_api(&mut self, _invoke: tauri::ipc::Invoke<R>) -> bool {
        false
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttentionReadiness {
    platform: &'static str,
    /// `available` when the notification plugin loaded, else `unavailable`. Not a permission:
    /// whether the system shows the banner is the person's system setting, which no call reads.
    notifications: &'static str,
}

fn platform() -> &'static str {
    if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(windows) {
        "windows"
    } else {
        "linux"
    }
}

/// Unicode 16 general category Cf (format): bidi overrides and isolates, zero-width characters,
/// the soft hyphen, the byte-order mark and tag characters. Each can disguise a name.
const FORMAT_RANGES: &[(u32, u32)] = &[
    (0x00AD, 0x00AD),
    (0x0600, 0x0605),
    (0x061C, 0x061C),
    (0x06DD, 0x06DD),
    (0x070F, 0x070F),
    (0x0890, 0x0891),
    (0x08E2, 0x08E2),
    (0x180E, 0x180E),
    (0x200B, 0x200F),
    (0x202A, 0x202E),
    (0x2060, 0x2064),
    (0x2066, 0x206F),
    (0xFEFF, 0xFEFF),
    (0xFFF9, 0xFFFB),
    (0x110BD, 0x110BD),
    (0x110CD, 0x110CD),
    (0x13430, 0x1343F),
    (0x1BCA0, 0x1BCA3),
    (0x1D173, 0x1D17A),
    (0xE0001, 0xE0001),
    (0xE0020, 0xE007F),
];

fn is_format(c: char) -> bool {
    let code = u32::from(c);
    FORMAT_RANGES
        .iter()
        .any(|&(low, high)| (low..=high).contains(&code))
}

/// Zl and Zp: the line and paragraph separators.
fn is_line_break(c: char) -> bool {
    matches!(c, '\u{2028}' | '\u{2029}')
}

/// One line of at most `MAX_LINE_CHARS` characters: control characters and line or paragraph
/// separators become a space, format characters are dropped, and runs of spaces collapse.
fn notification_line(text: &str) -> String {
    let mut line = String::new();
    let mut count = 0;
    let mut space = false;
    for c in text.chars() {
        if is_format(c) {
            continue;
        }
        if c.is_control() || is_line_break(c) || c.is_whitespace() {
            space = !line.is_empty();
            continue;
        }
        let needed = if space { 2 } else { 1 };
        if count + needed > MAX_LINE_CHARS {
            break;
        }
        if space {
            line.push(' ');
            space = false;
        }
        line.push(c);
        count += needed;
    }
    line
}

#[tauri::command]
pub fn attention_readiness(app: AppHandle) -> AttentionReadiness {
    #[cfg(desktop)]
    let notifications = if app
        .try_state::<tauri_plugin_notification::Notification<tauri::Wry>>()
        .is_some()
    {
        "available"
    } else {
        "unavailable"
    };
    #[cfg(not(desktop))]
    let notifications = {
        let _ = &app;
        "unavailable"
    };
    AttentionReadiness {
        platform: platform(),
        notifications,
    }
}

/// `Ok` means the system was handed the notification; it may still not show it.
#[tauri::command]
pub fn attention_notify(app: AppHandle, title: String, body: String) -> Result<(), String> {
    let title = notification_line(&title);
    let body = notification_line(&body);
    if title.is_empty() {
        return Err("empty-title".to_string());
    }
    #[cfg(desktop)]
    {
        let notification = app
            .try_state::<tauri_plugin_notification::Notification<tauri::Wry>>()
            .ok_or_else(|| "unavailable".to_string())?;
        notification
            .builder()
            .title(title)
            .body(body)
            .show()
            .map_err(|error| error.to_string())
    }
    #[cfg(not(desktop))]
    {
        let _ = (&app, body);
        Err("unavailable".to_string())
    }
}

/// A waiting agent keeps asking until the person returns; a finished or failed task asks once.
#[tauri::command]
pub fn attention_request(app: AppHandle, waiting: bool) -> Result<(), String> {
    let window = app
        .get_webview_window(MAIN_WINDOW_LABEL)
        .ok_or_else(|| "no-window".to_string())?;
    let kind = if waiting {
        UserAttentionType::Critical
    } else {
        UserAttentionType::Informational
    };
    window
        .request_user_attention(Some(kind))
        .map_err(|error| error.to_string())
}

/// An answer the window cannot give counts as focused, as the page's bridge reads it, so nothing
/// fires on a guess.
#[tauri::command]
pub fn attention_window_focused(app: AppHandle) -> bool {
    app.get_webview_window(MAIN_WINDOW_LABEL)
        .and_then(|window| window.is_focused().ok())
        .unwrap_or(true)
}

#[cfg(test)]
mod tests {
    use super::notification_line;

    #[test]
    fn a_notification_line_is_one_short_line() {
        assert_eq!(notification_line("  Claude\nCode\u{7}  "), "Claude Code");
        assert_eq!(notification_line(&"a".repeat(400)).chars().count(), 160);
        assert_eq!(notification_line("a\u{2028}b\u{2029}c\r\n\td"), "a b c d");
    }

    #[test]
    fn a_planted_name_loses_its_disguise() {
        // A right-to-left override turns "Codex\u{202E}gpj.exe" around on screen.
        assert_eq!(notification_line("Codex\u{202E}gpj.exe"), "Codexgpj.exe");
        assert_eq!(
            notification_line("Clau\u{200B}de\u{200D}\u{2060}"),
            "Claude"
        );
        assert_eq!(notification_line("\u{FEFF}\u{2066}Atlas\u{2069}"), "Atlas");
        assert_eq!(notification_line("Atlas\u{E0041}\u{E007F}"), "Atlas");
        assert_eq!(notification_line("\u{00AD}\u{061C}\u{180E}"), "");
    }

    #[test]
    fn the_cut_keeps_whole_characters() {
        let line = notification_line(&format!("{} {}", "é".repeat(159), "tail"));
        assert_eq!(line.chars().count(), 159);
    }

    #[cfg(desktop)]
    #[test]
    fn the_notification_plugin_runs_without_its_page_script() {
        use tauri::plugin::Plugin;
        let inner = tauri_plugin_notification::init::<tauri::test::MockRuntime>();
        assert!(inner.initialization_script().is_some());
        let plugin = super::notification_plugin::<tauri::test::MockRuntime>();
        assert_eq!(plugin.name(), "notification");
        assert!(plugin.initialization_script().is_none());
        assert!(plugin.initialization_script_2().is_none());
    }
}
