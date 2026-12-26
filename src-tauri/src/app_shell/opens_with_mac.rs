//! Atlas opens as the person logs in, in the menu bar and with no window. macOS keeps whether it does and
//! can be told otherwise in System Settings, so it is asked each time and never remembered here.

use tauri::AppHandle;
#[cfg(target_os = "macos")]
use tauri::Runtime;

#[cfg(target_os = "macos")]
use super::closed_window::{Kept, is_first_time, stays};
#[cfg(target_os = "macos")]
use super::system_calls::macos::login_item;
#[cfg(target_os = "macos")]
pub(crate) use super::system_calls::macos::login_item::LoginItem;

/// The file whose presence says that Atlas turned it on by itself once, or found it decided.
#[cfg(any(target_os = "macos", test))]
const DECIDED: &str = "opens-with-the-mac-decided";

/// A run that checks the app must not enter it in the person's list.
#[cfg(target_os = "macos")]
fn asks_macos() -> bool {
    std::env::var_os(crate::WEBVIEW_VERIFY_ENV).is_none()
        && !super::webview_verify::stays_out_of_sight()
}

/// How macOS has it now. `None` in a run that only checks the app.
#[cfg(target_os = "macos")]
pub(crate) fn state() -> Option<LoginItem> {
    asks_macos().then(login_item::state)
}

/// Turns it on or off. `false` where macOS did not take it. Where the person turned it off in System
/// Settings, only they can turn it on, so that page opens.
#[tauri::command(async)]
pub(crate) fn opens_with_mac_set(app: AppHandle, is_on: bool) -> bool {
    actor_kit::blocking::in_place(|| turns(&app, is_on))
}

#[cfg(not(target_os = "macos"))]
fn turns(_: &AppHandle, _: bool) -> bool {
    false
}

#[cfg(target_os = "macos")]
fn turns(app: &AppHandle, is_on: bool) -> bool {
    match state() {
        None => return false,
        Some(LoginItem::TurnedOffInSettings) if is_on => {
            return app.run_on_main_thread(login_item::open_settings).is_ok();
        }
        _ => {}
    }
    if let Some(app_data) = app_data(app) {
        is_first_time(&app_data, DECIDED);
    }
    let turned = login_item::turn(is_on);
    if let Err(error) = &turned {
        log::warn!("opens with the Mac: macOS did not take it: {error}");
    }
    turned.is_ok()
}

#[cfg(target_os = "macos")]
fn app_data<R: Runtime>(app: &AppHandle<R>) -> Option<std::path::PathBuf> {
    use tauri::Manager as _;
    app.path().app_data_dir().ok()
}

/// An agent or a terminal is at work: the first time, Atlas enters itself in the list and says so once.
#[cfg(target_os = "macos")]
pub(super) fn hears_of_work<R: Runtime>(app: &AppHandle<R>, kept: Kept) {
    use std::sync::atomic::{AtomicBool, Ordering};
    static WAS_HEARD: AtomicBool = AtomicBool::new(false);

    let is_work = kept.terminals + kept.chats > 0;
    if !is_work || !stays(app) || !asks_macos() || WAS_HEARD.swap(true, Ordering::Relaxed) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let Some(app_data) = app_data(&app) else {
            return;
        };
        if !is_first_time(&app_data, DECIDED) || login_item::state() != LoginItem::Off {
            return;
        }
        if let Err(error) = login_item::turn(true) {
            log::warn!("opens with the Mac: macOS did not take it: {error}");
            // Nothing was entered, so the next run may try: this copy may have stood in a disk image.
            let _ = std::fs::remove_file(app_data.join(DECIDED));
            return;
        }
        if login_item::state() == LoginItem::On {
            let main = app.clone();
            let _ = app.run_on_main_thread(move || super::tray::says_it_opens_with_mac(&main));
        }
    });
}

/// Whether macOS opened Atlas at login, so that no window is made. Known only while the app starts.
#[cfg(target_os = "macos")]
pub(crate) fn opened_at_login() -> bool {
    login_item::opened_this_app()
}

#[cfg(test)]
mod tests {
    use super::DECIDED;
    use crate::app_shell::closed_window::is_first_time;

    #[test]
    fn it_is_turned_on_by_itself_once_and_never_again() {
        let app_data = tempfile::tempdir().unwrap();
        assert!(is_first_time(app_data.path(), DECIDED));
        assert!(!is_first_time(app_data.path(), DECIDED));
    }

    #[test]
    fn a_newer_decided_file_is_kept_as_it_is() {
        let app_data = tempfile::tempdir().unwrap();
        let file = app_data.path().join(DECIDED);
        std::fs::write(&file, "of a later Atlas").unwrap();
        assert!(!is_first_time(app_data.path(), DECIDED));
        assert_eq!(std::fs::read_to_string(file).unwrap(), "of a later Atlas");
    }
}
