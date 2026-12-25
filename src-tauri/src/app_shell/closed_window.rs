//! What Atlas does once its window is closed: it stays, for the menu bar item, and gives back what the
//! page took. A page that still holds words or runs something is only hidden, and goes when it no
//! longer does. Asking for the window makes a new one.
//!
//! No release does this yet ([`STAYS`]): there closing the window ends Atlas.

use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use tauri::{AppHandle, Manager, Runtime};

use super::quit::QuitQuestion;
use crate::MAIN_WINDOW_LABEL;

/// Set by `ATLAS_STAYS_AFTER_CLOSING=on` when the app is built, until a schedule runs with no page
/// and the first use tells the person that Atlas stays.
const STAYS: bool = cfg!(target_os = "macos")
    && matches!(option_env!("ATLAS_STAYS_AFTER_CLOSING"), Some(value) if is_on(value));

const fn is_on(value: &str) -> bool {
    matches!(value.as_bytes(), b"on")
}

/// A hidden page that has nothing left to lose stays this long, since one turn's end is often the next
/// one's start.
const RESTS_BEFORE_IT_GOES: Duration = Duration::from_secs(5);
/// WebKit writes what the page stored a moment after the page has gone, and a person who closed the
/// window by mistake has it back sooner.
const HELPERS_STAY: Duration = Duration::from_secs(15);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
enum Page {
    #[default]
    Shown,
    /// The window is hidden, for what its page holds. The number tells one closing from the next.
    Held(u64),
    /// There is no page.
    Gone(u64),
}

#[derive(Debug, Default)]
struct Standing {
    page: Page,
    closings: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Closing {
    Hide,
    LetGo,
}

impl Standing {
    fn close(&mut self, holds: bool) -> Closing {
        self.closings += 1;
        if holds {
            self.page = Page::Held(self.closings);
            Closing::Hide
        } else {
            self.page = Page::Gone(self.closings);
            Closing::LetGo
        }
    }

    /// The hidden page of closing `number` may go, if that is still how things stand.
    fn lets_go(&mut self, number: u64) -> bool {
        let is_still_hidden = self.page == Page::Held(number);
        if is_still_hidden {
            self.page = Page::Gone(number);
        }
        is_still_hidden
    }
}

#[derive(Debug, Default)]
pub(crate) struct ClosedWindow(Mutex<Standing>);

impl ClosedWindow {
    fn standing(&self) -> MutexGuard<'_, Standing> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Whether closing the window leaves Atlas running.
pub(crate) const fn stays() -> bool {
    STAYS
}

/// The person closed the window. `true` when it must not go, as its page still holds something.
pub(crate) fn hides(app: &AppHandle) -> bool {
    keep_place_of_window(app);
    let holds = app.state::<QuitQuestion>().holds();
    let closing = app.state::<ClosedWindow>().standing().close(holds);
    if closing == Closing::LetGo {
        return false;
    }
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = window.hide();
    }
    true
}

/// The page holds nothing any more. If its window is hidden, it goes.
pub(crate) fn nothing_held<R: Runtime>(app: &AppHandle<R>) {
    let Page::Held(number) = app.state::<ClosedWindow>().standing().page else {
        return;
    };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(RESTS_BEFORE_IT_GOES).await;
        if app.state::<QuitQuestion>().holds()
            || !app.state::<ClosedWindow>().standing().lets_go(number)
        {
            return;
        }
        if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL)
            && let Err(error) = window.destroy()
        {
            log::warn!("closed window: its page stays: {error}");
        }
    });
}

/// The window is gone, with its page. WebKit's other processes would stay for minutes.
pub(crate) fn page_went(app: &AppHandle) {
    let Page::Gone(number) = app.state::<ClosedWindow>().standing().page else {
        return;
    };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(HELPERS_STAY).await;
        let closed = app.state::<ClosedWindow>();
        // Held while they end, so that no window opens on a process that is about to go.
        let standing = closed.standing();
        if standing.page == Page::Gone(number) {
            end_helpers();
        }
    });
}

#[cfg(target_os = "macos")]
fn end_helpers() {
    let ended = machine_calls::macos::processes::end_own_webkit();
    log::info!("closed window: {ended} processes of WebKit ended");
}

#[cfg(not(target_os = "macos"))]
fn end_helpers() {}

/// Makes the window anew if it is gone, and says whether it did.
pub(crate) fn brings_back(app: &AppHandle) -> bool {
    let closed = app.state::<ClosedWindow>();
    let before = std::mem::take(&mut closed.standing().page);
    if !matches!(before, Page::Gone(_)) || app.get_webview_window(MAIN_WINDOW_LABEL).is_some() {
        return false;
    }
    let windows = &app.config().app.windows;
    let Some(config) = windows.iter().find(|one| one.label == MAIN_WINDOW_LABEL) else {
        return false;
    };
    let made = tauri::WebviewWindowBuilder::from_config(app, config)
        .and_then(tauri::WebviewWindowBuilder::build);
    if let Err(error) = &made {
        log::error!("closed window: it could not be opened again: {error}");
        closed.standing().page = before;
    }
    made.is_ok()
}

/// The next window opens where this one stood, as after a start.
fn keep_place_of_window(app: &AppHandle) {
    use tauri_plugin_window_state::AppHandleExt;
    // The harness runs without that plugin.
    if std::env::var_os(crate::WEBVIEW_VERIFY_ENV).is_some() {
        return;
    }
    if let Err(error) = app.save_window_state(crate::WINDOW_STATE_FLAGS) {
        log::warn!("closed window: its place was not kept: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_release_stays() {
        assert_eq!(
            stays(),
            option_env!("ATLAS_STAYS_AFTER_CLOSING") == Some("on")
        );
        assert!(is_on("on") && !is_on("off") && !is_on(""));
    }

    #[test]
    fn a_page_with_nothing_to_lose_goes_at_once() {
        let mut standing = Standing::default();
        assert_eq!(standing.close(false), Closing::LetGo);
        assert_eq!(standing.page, Page::Gone(1));
    }

    #[test]
    fn a_page_that_holds_something_goes_once_it_does_not() {
        let mut standing = Standing::default();
        assert_eq!(standing.close(true), Closing::Hide);
        assert!(standing.lets_go(1));
        assert_eq!(standing.page, Page::Gone(1));
        assert!(!standing.lets_go(1), "it goes once");
    }

    #[test]
    fn a_window_that_was_opened_again_is_left_alone() {
        let mut standing = Standing::default();
        standing.close(true);
        standing.page = Page::Shown;
        assert!(!standing.lets_go(1));
        standing.close(true);
        assert!(!standing.lets_go(1), "the wait of the first closing");
        assert!(standing.lets_go(2));
    }
}
