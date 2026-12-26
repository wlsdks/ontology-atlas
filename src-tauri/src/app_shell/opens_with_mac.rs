//! Atlas opens as the person logs in, in the menu bar and with no window. macOS keeps whether it does and
//! can be told otherwise in System Settings, so it is asked each time and never remembered here.

use serde::Serialize;
use tauri::AppHandle;
#[cfg(target_os = "macos")]
use tauri::Runtime;

#[cfg(target_os = "macos")]
use super::closed_window::{Kept, is_first_time, stays};
#[cfg(target_os = "macos")]
use super::system_calls::macos::login_item::{self, LoginItem};

/// The file whose presence says that Atlas turned it on by itself once, or found it decided.
#[cfg(any(target_os = "macos", test))]
const DECIDED: &str = "opens-with-the-mac-decided";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(
    not(target_os = "macos"),
    expect(dead_code, reason = "macOS alone answers")
)]
pub(crate) enum OpensWithMac {
    On,
    Off,
    TurnedOffInSettings,
    /// Not a Mac, or a run that only checks the app.
    NotHere,
}

/// A run that checks the app must not enter it in the person's list.
#[cfg(target_os = "macos")]
fn asks_macos() -> bool {
    std::env::var_os(crate::WEBVIEW_VERIFY_ENV).is_none()
        && !super::webview_verify::stays_out_of_sight()
}

#[cfg(target_os = "macos")]
fn state() -> OpensWithMac {
    if !asks_macos() {
        return OpensWithMac::NotHere;
    }
    match login_item::state() {
        LoginItem::On => OpensWithMac::On,
        LoginItem::Off => OpensWithMac::Off,
        LoginItem::TurnedOffInSettings => OpensWithMac::TurnedOffInSettings,
    }
}

#[cfg(not(target_os = "macos"))]
fn state() -> OpensWithMac {
    OpensWithMac::NotHere
}

#[tauri::command(async)]
pub(crate) fn opens_with_mac() -> OpensWithMac {
    actor_kit::blocking::in_place(state)
}

/// Turns it on or off and says how it stands then. Where the person turned it off in System Settings, only
/// they can turn it on, so that page opens.
#[tauri::command(async)]
pub(crate) fn opens_with_mac_set(app: AppHandle, is_on: bool) -> OpensWithMac {
    actor_kit::blocking::in_place(|| turned(app, is_on))
}

fn turned(app: AppHandle, is_on: bool) -> OpensWithMac {
    #[cfg(target_os = "macos")]
    match state() {
        OpensWithMac::NotHere => {}
        OpensWithMac::TurnedOffInSettings if is_on => {
            let _ = app.run_on_main_thread(login_item::open_settings);
        }
        _ => {
            decides(&app);
            if let Err(error) = login_item::turn(is_on) {
                log::warn!("opens with the Mac: macOS did not take it: {error}");
            }
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, is_on);
    state()
}

/// `true` the first time alone.
#[cfg(target_os = "macos")]
fn decides<R: Runtime>(app: &AppHandle<R>) -> bool {
    use tauri::Manager as _;
    let app_data = app.path().app_data_dir();
    app_data.is_ok_and(|app_data| is_first_time(&app_data, DECIDED))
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
        if !decides(&app) || login_item::state() != LoginItem::Off {
            return;
        }
        if let Err(error) = login_item::turn(true) {
            log::warn!("opens with the Mac: macOS did not take it: {error}");
            return;
        }
        let main = app.clone();
        let _ = app.run_on_main_thread(move || super::tray::says_it_opens_with_mac(&main));
    });
}

/// Whether macOS opened Atlas at login, so that no window is made. Known only while the app starts.
#[cfg(target_os = "macos")]
pub(crate) fn opened_at_login() -> bool {
    login_item::opened_this_app()
}

#[cfg(test)]
mod tests {
    use super::{DECIDED, OpensWithMac};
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

    #[test]
    fn the_page_is_told_in_its_own_words() {
        let told = [
            OpensWithMac::On,
            OpensWithMac::Off,
            OpensWithMac::TurnedOffInSettings,
            OpensWithMac::NotHere,
        ];
        let told = serde_json::to_string(&told).unwrap();
        assert_eq!(told, r#"["on","off","turnedOffInSettings","notHere"]"#);
    }
}
