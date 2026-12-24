#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
pub(crate) mod app_log;
pub(crate) mod deep_link;
#[cfg(target_os = "macos")]
pub(crate) mod open_file_limit;
pub(crate) mod open_in_editor;
pub(crate) mod own_pages;
pub(crate) mod quit;
pub(crate) mod save_text_file;
pub(crate) mod title_bar;
pub(crate) mod trash;
#[cfg(target_os = "macos")]
pub(crate) mod tray;
pub(crate) mod window;

use std::path::Path;
use std::process::{Command, Stdio};
use tauri::AppHandle;
use window::show_main_window;

/// Only `http`/`https`: the screen's address goes straight to the OS, so any other
/// scheme could open arbitrary things. Uses one OS command instead of a plugin.
#[tauri::command]
pub(crate) fn open_external_url(url: String) -> Result<(), String> {
    if !is_openable_url(&url) {
        return Err(format!("refused-scheme:{url}"));
    }
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut c = Command::new("/usr/bin/open");
        c.arg(&url);
        c
    };
    #[cfg(target_os = "windows")]
    let mut command = {
        // No shell: `cmd /C start` would let a metacharacter in the URL (`&`, `|`,
        // `%`, `^`) run a command, and the openable-URL check allows those since it
        // only bars whitespace. rundll32 hands the URL straight to the protocol
        // handler as one argument.
        let mut c = Command::new("rundll32.exe");
        c.args(["url.dll,FileProtocolHandler", &url]);
        c
    };
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    let mut command = {
        let mut c = Command::new("xdg-open");
        c.arg(&url);
        c
    };
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|err| format!("open-failed:{err}"))?;

    // Dropping a `Child` does not reap it; a detached wait keeps the command instant
    // without leaving a zombie per clicked link.
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

/// An allowlist, because denylists miss new schemes.
pub(crate) fn is_openable_url(url: &str) -> bool {
    let lowered = url.trim().to_ascii_lowercase();
    (lowered.starts_with("https://") || lowered.starts_with("http://"))
        && !url.chars().any(char::is_whitespace)
}

/// Every Show in Finder fails as `reveal-failed`, whatever stopped it: the screen says the reveal
/// sentence and the old text rides as the detail, which the page never shows.
pub(crate) fn reveal_failure(error: String) -> String {
    if error == "reveal-failed" || error.starts_with("reveal-failed:") {
        error
    } else {
        crate::coded_error::coded("reveal-failed", error)
    }
}

/// What `open` may take. It answers once Finder has the request, or after minutes when Finder
/// hangs; Finder may still show the folder then.
#[cfg(target_os = "macos")]
const OPEN_DEADLINE: std::time::Duration = std::time::Duration::from_secs(15);

/// The one place that names `open`, which the hidden test app replaces (`scripts/walk`).
#[cfg(any(target_os = "macos", test))]
fn open_command() -> Command {
    Command::new("open")
}

/// `-a Finder`: a folder that is a bundle is shown, never launched.
#[cfg(any(target_os = "macos", test))]
fn open_folder_in_finder_command(dir: &Path) -> Command {
    let mut command = open_command();
    command.arg("-a").arg("Finder").arg(dir);
    command
}

/// Opens `dir` in Finder.
#[cfg(target_os = "macos")]
pub(crate) fn open_folder_in_finder(dir: &Path) -> Result<(), String> {
    finished_opening(open_folder_in_finder_command(dir), OPEN_DEADLINE)
}

/// Shows `path` selected in its folder.
#[cfg(target_os = "macos")]
pub(crate) fn select_in_finder(path: &Path) -> Result<(), String> {
    let mut command = open_command();
    command.arg("-R").arg(path);
    finished_opening(command, OPEN_DEADLINE)
}

#[cfg(target_os = "macos")]
fn finished_opening(command: Command, limit: std::time::Duration) -> Result<(), String> {
    use crate::child_process::command_output::{CaptureError, run_to_exit};
    const MAX_BYTES: u64 = 64 * 1024;
    match run_to_exit(command, limit, MAX_BYTES) {
        Ok((status, _)) if status.success() => Ok(()),
        Ok((status, _)) => Err(format!("open exited with status {status}")),
        Err(CaptureError::TimedOut) => {
            Err(format!("open did not finish within {}s", limit.as_secs()))
        }
        Err(CaptureError::Unavailable | CaptureError::TooLarge) => {
            Err("open did not run to its end".into())
        }
    }
}

/// Explorer or the desktop's file manager, with the item selected in its folder. Callers
/// pass a path their own vault checks already resolved; nothing is opened or launched.
/// A fresh thread keeps the shell's COM apartment (Windows) and the D-Bus client's own
/// runtime (Linux) away from the async runtime's threads.
///
/// The plugin's Windows arm reports success even when Explorer refuses, so the one failure
/// detectable beforehand, an entry that vanished after the vault check, is checked here.
#[cfg(any(windows, target_os = "linux"))]
pub(crate) fn reveal_in_file_manager(path: &Path) -> Result<(), String> {
    reveal_target_present(path)?;
    std::thread::scope(|scope| {
        scope
            .spawn(|| tauri_plugin_opener::reveal_item_in_dir(path))
            .join()
    })
    .map_err(|_| crate::coded_error::coded("reveal-failed", "the file manager call panicked"))?
    .map_err(|error| crate::coded_error::coded("reveal-failed", error))
}

#[cfg(any(windows, target_os = "linux", test))]
fn reveal_target_present(path: &Path) -> Result<(), String> {
    match std::fs::symlink_metadata(path) {
        Ok(_) => Ok(()),
        Err(error) => Err(crate::coded_error::coded("reveal-failed", error)),
    }
}

#[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
pub(crate) fn reveal_in_file_manager(_path: &Path) -> Result<(), String> {
    Err("reveal-unsupported-on-this-platform".into())
}

/// The native window drop is the only way a dropped path reaches the Library: Rust offers
/// what was dropped and the page gets the offer, never a path it could name itself. The
/// walk runs on its own thread because this callback is on the main thread.
pub(crate) fn answer_drag_drop(app: &AppHandle, event: &tauri::DragDropEvent) {
    use crate::library::dropped::{
        SOURCE_DROP_EVENT, SourceDropEvent, answer_drop, begin_armed_drop, drop_armed,
    };
    use tauri::Emitter;

    if !drop_armed() {
        return;
    }
    match event {
        tauri::DragDropEvent::Enter { .. } => {
            let _ = app.emit(SOURCE_DROP_EVENT, SourceDropEvent::Over);
        }
        tauri::DragDropEvent::Leave => {
            let _ = app.emit(SOURCE_DROP_EVENT, SourceDropEvent::Leave);
        }
        tauri::DragDropEvent::Drop { paths, .. } => {
            let Some(drop) = begin_armed_drop() else {
                return;
            };
            let _ = app.emit(SOURCE_DROP_EVENT, SourceDropEvent::Reading);
            let app = app.clone();
            let paths = paths.clone();
            std::thread::spawn(move || {
                answer_drop(drop, &paths, |event| {
                    let _ = app.emit(SOURCE_DROP_EVENT, event);
                });
            });
        }
        _ => {}
    }
}

/// The URL is never logged: it may be a trick link and its payload a server config.
/// The only effect is a pre-filled form the person still confirms.
#[cfg(desktop)]
pub(crate) fn answer_deep_link(app: &AppHandle, url: &str) {
    let payload = match deep_link::parse_install_deep_link(url) {
        Ok(payload) => payload,
        Err(refusal) => {
            // Dropped, not redirected, so a refused URL cannot move the window.
            log::warn!("deep link refused: {refusal}");
            return;
        }
    };
    log::info!(
        "deep link: opening the connector form with a {} byte install payload",
        payload.len()
    );
    show_main_window(app);
    if let Err(error) = deep_link::keep_install_link(app, &payload) {
        log::warn!(
            "deep link: the page was not told, and finds the link when it next asks: {error}"
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Explorer's own failure is invisible to the plugin, so a vanished entry must fail here.
    #[test]
    fn a_reveal_target_that_vanished_is_a_visible_error() {
        let missing_temp = tempfile::tempdir().expect("a temporary folder");
        let missing = missing_temp.path().join(format!(
            "atlas-reveal-missing-{}/note.md",
            std::process::id()
        ));
        let refused = reveal_target_present(&missing).unwrap_err();
        assert!(refused.starts_with("reveal-failed: "), "{refused}");
        assert!(reveal_target_present(&std::env::temp_dir()).is_ok());
    }

    /// The screen's address goes straight to the OS, so a bypass could open anything.
    #[test]
    fn only_http_urls_are_handed_to_the_os() {
        for good in [
            "https://example.com",
            "http://example.com/a?b=c",
            "HTTPS://EXAMPLE.COM",
        ] {
            assert!(super::is_openable_url(good), "{good} was blocked");
        }
        for bad in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "data:text/html,x",
            "ftp://example.com",
            "/ko/topology/",
            "",
            "https://exa mple.com",
            "https://example.com\nfile:///etc/passwd",
        ] {
            assert!(!super::is_openable_url(bad), "{bad:?} would be opened");
        }
        // The command asks. A path no computer has, so that one which stops asking opens nothing.
        let nowhere = "/ko/topology/";
        assert_eq!(
            super::open_external_url(nowhere.into()),
            Err(format!("refused-scheme:{nowhere}"))
        );
    }

    /// Reveal calls the opener crate from Rust only. Registering the plugin or granting an
    /// `opener:` permission would let the WebView open any URL or program, which reveal never needs.
    #[test]
    fn the_webview_gets_no_opener_permission() {
        let capability = include_str!("../../capabilities/default.json");
        assert!(
            !capability.contains("opener:"),
            "the WebView was granted the opener plugin"
        );
    }

    #[test]
    fn a_reveal_failure_is_coded_once() {
        assert_eq!(
            reveal_failure("open exited with status 1".into()),
            "reveal-failed: open exited with status 1"
        );
        assert_eq!(
            reveal_failure("reveal-failed: gone".into()),
            "reveal-failed: gone"
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn an_open_that_finder_never_answers_is_ended() {
        let mut stuck = Command::new("sleep");
        stuck.arg("60");
        let asked = std::time::Instant::now();
        let error = finished_opening(stuck, std::time::Duration::from_millis(200)).unwrap_err();
        assert!(error.starts_with("open did not finish"), "{error}");
        assert!(asked.elapsed() < std::time::Duration::from_secs(10));
        assert!(finished_opening(Command::new("true"), OPEN_DEADLINE).is_ok());
        assert!(finished_opening(Command::new("false"), OPEN_DEADLINE).is_err());
    }

    #[test]
    fn reveal_app_log_dir_opens_only_the_given_folder_in_finder() {
        let command = open_folder_in_finder_command(Path::new("/tmp/atlas logs"));
        assert_eq!(command.get_program(), "open");
        let args: Vec<_> = command.get_args().collect();
        assert_eq!(args, ["-a", "Finder", "/tmp/atlas logs"]);
    }
}
