//! Tells the person an agent needs them while the window is in the background. The page decides
//! when and sends one short title and body; notifications go through the notification plugin's
//! Rust side, so the webview holds no `notification:` grant.
//!
//! On the desktop, tauri-plugin-notification 2.8 answers every permission question with
//! "granted" and drops most delivery errors, so nothing here claims a permission state: it
//! says only whether the plugin loaded, and a sent notification is one the system was handed.

use std::sync::Arc;

use atlas_contract::{FailureClass, FailureCode, lists_codes};
use tauri::{AppHandle, Manager, Runtime, UserAttentionType};
use tauri_plugin_notification::Notification;

use crate::MAIN_WINDOW_LABEL;
use crate::app_shell::notice_sound::NOTICE_SOUND;

mod notification_line;
pub(super) mod operations;
mod quiet_plugin;

/// What the notices need of the app.
#[derive(Clone)]
pub(super) struct Needs(Arc<dyn PersonsScreen>);

trait PersonsScreen: Send + Sync {
    fn can_notify(&self) -> bool;
    fn notify(&self, title: String, body: String, sounds: bool) -> Result<(), AttentionFailure>;
    fn ask_for_attention(&self, how: UserAttentionType) -> Result<(), AttentionFailure>;
    /// `None` when the window cannot say.
    fn is_window_focused(&self) -> Option<bool>;
}

/// Why the system did not take a notice.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum AttentionFailure {
    /// By the system, or before it: no plugin, no window, or a title with nothing to read.
    Refused,
}

#[lists_codes]
impl FailureCode for AttentionFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Refused => "attention-refused",
        }
    }

    fn class(&self) -> FailureClass {
        FailureClass::Outside
    }
}

impl Needs {
    pub(super) fn of<R: Runtime>(app: &AppHandle<R>) -> Self {
        // Loaded here and not in `lib.rs`, so the plugin comes and goes with this folder.
        if !app.can_notify()
            && let Err(error) = app.plugin(quiet_plugin::notification_plugin())
        {
            log::warn!("the notification plugin did not load: {error}");
        }
        Self(Arc::new(app.clone()))
    }
}

impl<R: Runtime> PersonsScreen for AppHandle<R> {
    fn can_notify(&self) -> bool {
        self.try_state::<Notification<R>>().is_some()
    }

    fn notify(&self, title: String, body: String, sounds: bool) -> Result<(), AttentionFailure> {
        let notification = self
            .try_state::<Notification<R>>()
            .ok_or_else(|| refused("no notification plugin"))?;
        let mut notice = notification.builder().title(title).body(body);
        if sounds {
            notice = notice.sound(NOTICE_SOUND);
        }
        let shown = notice.show();
        shown.map_err(refused)
    }

    fn ask_for_attention(&self, how: UserAttentionType) -> Result<(), AttentionFailure> {
        let window = self
            .get_webview_window(MAIN_WINDOW_LABEL)
            .ok_or_else(|| refused("no window"))?;
        window.request_user_attention(Some(how)).map_err(refused)
    }

    fn is_window_focused(&self) -> Option<bool> {
        self.get_webview_window(MAIN_WINDOW_LABEL)?
            .is_focused()
            .ok()
    }
}

fn refused(error: impl std::fmt::Display) -> AttentionFailure {
    log::debug!("the system refused a notice: {error}");
    AttentionFailure::Refused
}
