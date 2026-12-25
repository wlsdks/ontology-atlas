//! What Atlas does once its window is closed: it stays, for the menu bar item, and gives back what the
//! page took. A page that still holds words or runs something is only hidden, and goes when it no
//! longer does. Asking for the window makes a new one, at the same place. The clock of the schedules is
//! in the page, so the page leaves the time of the next one behind and is made anew for it, unseen.
//!
//! No release does this yet ([`STAYS`]): there closing the window ends Atlas.

use std::fs::OpenOptions;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Manager, Runtime, WebviewUrl};

use super::quit::QuitQuestion;
use crate::MAIN_WINDOW_LABEL;

/// Set by `ATLAS_PUBLIC_STAYS_AFTER_CLOSING=on` when the app is built, for the page as well
/// (`src/shared/lib/desktop-shell/stays-after-closing.ts`).
const STAYS: bool = cfg!(target_os = "macos")
    && matches!(option_env!("ATLAS_PUBLIC_STAYS_AFTER_CLOSING"), Some(value) if is_on(value));

const fn is_on(value: &str) -> bool {
    matches!(value.as_bytes(), b"on")
}

/// A hidden page that has nothing left to lose stays this long, since one turn's end is often the next
/// one's start.
const RESTS_BEFORE_IT_GOES: Duration = Duration::from_secs(5);
/// WebKit writes what the page stored a moment after the page has gone, and a person who closed the
/// window by mistake has it back sooner.
const HELPERS_STAY: Duration = Duration::from_secs(15);
/// How long a hidden page may wait to start a schedule that is due, for an agent's sign-in or for room
/// on the computer. A start that is refused all that time is tried again after [`TRIED_AGAIN_AFTER`].
const DUE_WAITS: Duration = Duration::from_mins(10);
const TRIED_AGAIN_AFTER: Duration = Duration::from_mins(30);
/// The clock that a wait is counted by stands still while the Mac sleeps, so a long one is counted anew.
const LONGEST_SLEEP: Duration = Duration::from_mins(5);

/// Tells the page that it returns, so that it opens the folder it had and does not ask which
/// (`src/shared/lib/desktop-shell/window-returns.ts`).
const RETURNS: &str = "Object.defineProperty(window, 'atlasReturns', { value: true });";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
enum Page {
    #[default]
    Shown,
    /// It runs in a hidden window. The number tells one closing from the next.
    Hidden(u64),
    /// There is no page.
    Gone(u64),
}

/// What the page last said of its schedules.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub(crate) struct Schedules {
    pub(crate) is_running: bool,
    pub(crate) next: Option<SystemTime>,
}

/// What the person chose for the time in which nobody looks, as the page last said it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Choices {
    /// Closing the window ends Atlas.
    pub(crate) ends_with_window: bool,
    /// A session that waits for long is told by a notice.
    pub(crate) tells_of_waits: bool,
}

#[derive(Debug, Default)]
struct Standing {
    choices: Choices,
    page: Page,
    closings: u64,
    schedules: Schedules,
    /// The hidden page waited long enough for a schedule that is due.
    waited: bool,
    /// Where the page was, without a folder if it had none open.
    left: Option<Left>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Left {
    address: PathBuf,
    had_folder: bool,
}

impl Standing {
    /// The window closes. `true`: its page is hidden and not let go.
    fn close(&mut self, holds: bool) -> bool {
        self.closings += 1;
        let is_hidden = holds || self.schedules.is_running;
        self.waited = false;
        self.page = if is_hidden {
            Page::Hidden(self.closings)
        } else {
            Page::Gone(self.closings)
        };
        is_hidden
    }

    /// Whether the hidden page of closing `number` has nothing left to do.
    fn is_done(&self, number: u64, holds: bool, now: SystemTime) -> bool {
        let is_due = self.schedules.next.is_some_and(|next| next <= now);
        self.page == Page::Hidden(number)
            && !holds
            && !self.schedules.is_running
            && (self.waited || !is_due)
    }

    /// When a page is made for the next schedule.
    fn wakes(&self, now: SystemTime) -> Option<SystemTime> {
        let next = self.schedules.next?;
        Some(if next > now {
            next
        } else {
            now + TRIED_AGAIN_AFTER
        })
    }
}

/// The folder open in the window, handed over by the root.
type HasFolder<R> = fn(&AppHandle<R>) -> bool;

pub(crate) struct ClosedWindow<R: Runtime = tauri::Wry> {
    standing: Mutex<Standing>,
    has_folder: HasFolder<R>,
}

/// The file whose presence says that the person was told that Atlas stays.
const TOLD: &str = "stays-after-closing-told";

impl<R: Runtime> ClosedWindow<R> {
    pub(crate) fn new(has_folder: HasFolder<R>) -> Self {
        Self {
            standing: Mutex::default(),
            has_folder,
        }
    }

    fn standing(&self) -> MutexGuard<'_, Standing> {
        self.standing.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// A page that loads again has said nothing yet.
    pub(crate) fn forget_page(&self) {
        self.standing().schedules = Schedules::default();
    }
}

/// Whether closing the window leaves Atlas running.
pub(crate) fn stays(app: &AppHandle) -> bool {
    let closed = app.state::<ClosedWindow>();
    STAYS && !closed.standing().choices.ends_with_window
}

/// Whether a session that waits for long is told by a notice.
#[cfg(target_os = "macos")]
pub(crate) fn tells_of_waits(app: &AppHandle) -> bool {
    let closed = app.state::<ClosedWindow>();
    STAYS && closed.standing().choices.tells_of_waits
}

/// Whether nobody was told in this folder yet. It says so once: of a folder that takes no file it says
/// no, so that nobody is told at every closing.
fn is_first_time(app_data: &Path) -> bool {
    let told = app_data.join(TOLD);
    let file = OpenOptions::new().write(true).create_new(true).open(told);
    file.is_ok()
}

#[cfg(target_os = "macos")]
fn tells_the_first_time(app: &AppHandle) {
    if app.path().app_data_dir().is_ok_and(|it| is_first_time(&it)) {
        super::tray::says_that_atlas_stays(app);
    }
}

#[cfg(not(target_os = "macos"))]
fn tells_the_first_time(_: &AppHandle) {}

/// The person closed the window. `true` when it must not go, as its page still has something to do.
pub(crate) fn hides(app: &AppHandle) -> bool {
    keep_place_of_window(app);
    tells_the_first_time(app);
    let holds = app.state::<QuitQuestion>().holds();
    let closed = app.state::<ClosedWindow>();
    let left = left_by(app, closed.has_folder);
    let mut standing = closed.standing();
    standing.left = left;
    if !standing.close(holds) {
        return false;
    }
    let number = standing.closings;
    drop(standing);
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = window.hide();
    }
    waits_for_what_is_due(app, number);
    true
}

fn left_by(app: &AppHandle, has_folder: HasFolder<tauri::Wry>) -> Option<Left> {
    let url = app.get_webview_window(MAIN_WINDOW_LABEL)?.url().ok()?;
    let address = match url.query() {
        Some(query) => format!("{}?{query}", url.path()),
        None => url.path().to_owned(),
    };
    Some(Left {
        address: address.into(),
        had_folder: has_folder(app),
    })
}

/// The page said what its schedules do, what the person chose, or that it holds nothing any more.
pub(crate) fn page_said<R: Runtime>(app: &AppHandle<R>, schedules: Schedules, choices: Choices) {
    let closed = app.state::<ClosedWindow<R>>();
    let mut standing = closed.standing();
    standing.schedules = schedules;
    standing.choices = choices;
    if let Page::Hidden(number) = standing.page {
        drop(standing);
        goes_if_done(app, number);
    }
}

fn goes_if_done<R: Runtime>(app: &AppHandle<R>, number: u64) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(RESTS_BEFORE_IT_GOES).await;
        let holds = app.state::<QuitQuestion>().holds();
        {
            let closed = app.state::<ClosedWindow<R>>();
            let mut standing = closed.standing();
            if !standing.is_done(number, holds, SystemTime::now()) {
                return;
            }
            standing.page = Page::Gone(number);
        }
        if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL)
            && let Err(error) = window.destroy()
        {
            log::warn!("closed window: its page stays: {error}");
        }
    });
}

fn waits_for_what_is_due(app: &AppHandle, number: u64) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(DUE_WAITS).await;
        {
            let closed = app.state::<ClosedWindow>();
            let mut standing = closed.standing();
            if standing.page != Page::Hidden(number) {
                return;
            }
            standing.waited = true;
        }
        goes_if_done(&app, number);
    });
}

/// The window is gone, with its page. WebKit's other processes would stay for minutes.
pub(crate) fn page_went(app: &AppHandle) {
    let closed = app.state::<ClosedWindow>();
    let standing = closed.standing();
    let Page::Gone(number) = standing.page else {
        return;
    };
    let wakes = standing.wakes(SystemTime::now());
    drop(standing);
    let ending = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(HELPERS_STAY).await;
        let closed = ending.state::<ClosedWindow>();
        // Held while they end, so that no window opens on a process that is about to go.
        let standing = closed.standing();
        if standing.page == Page::Gone(number) {
            end_helpers();
        }
    });
    if let Some(at) = wakes {
        wake_at(app, number, at);
    }
}

fn wake_at(app: &AppHandle, number: u64, at: SystemTime) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        while let Ok(left) = at.duration_since(SystemTime::now()) {
            tokio::time::sleep(left.min(LONGEST_SLEEP)).await;
            if app.state::<ClosedWindow>().standing().page != Page::Gone(number) {
                return;
            }
        }
        let main = app.clone();
        let _ = app.run_on_main_thread(move || opens_unseen(&main, number));
    });
}

/// Makes the page for a schedule that is due. It goes as any hidden page does.
fn opens_unseen(app: &AppHandle, gone: u64) {
    let closed = app.state::<ClosedWindow>();
    let number = {
        let mut standing = closed.standing();
        if standing.page != Page::Gone(gone) {
            return;
        }
        standing.close(true);
        standing.closings
    };
    log::info!("closed window: a schedule is due");
    if makes_window(app, false) {
        crate::prepare_main_window(app);
        waits_for_what_is_due(app, number);
    } else {
        closed.standing().page = Page::Gone(gone);
    }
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
    let is_made = makes_window(app, true);
    if !is_made {
        closed.standing().page = before;
    }
    is_made
}

fn makes_window(app: &AppHandle, is_seen: bool) -> bool {
    let windows = &app.config().app.windows;
    let Some(config) = windows.iter().find(|one| one.label == MAIN_WINDOW_LABEL) else {
        return false;
    };
    let mut config = config.clone();
    config.visible &= is_seen;
    config.focus &= is_seen;
    let left = app.state::<ClosedWindow>().standing().left.clone();
    let returns = left.as_ref().is_some_and(|left| left.had_folder);
    if let Some(left) = left {
        config.url = WebviewUrl::App(left.address);
    }
    let made = tauri::WebviewWindowBuilder::from_config(app, &config).and_then(|new| {
        if returns {
            new.initialization_script(RETURNS).build()
        } else {
            new.build()
        }
    });
    if let Err(error) = &made {
        log::error!("closed window: it could not be opened again: {error}");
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

/// A time as the page says it, in milliseconds since 1970.
pub(crate) fn time_of(epoch_ms: u64) -> SystemTime {
    UNIX_EPOCH + Duration::from_millis(epoch_ms)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_folder::TestFolder;

    const NOON: u64 = 1_798_200_000_000;

    fn scheduled(next: u64, is_running: bool) -> Standing {
        Standing {
            schedules: Schedules {
                is_running,
                next: Some(time_of(next)),
            },
            ..Standing::default()
        }
    }

    #[test]
    fn only_a_build_that_asks_for_it_stays() {
        let asked = option_env!("ATLAS_PUBLIC_STAYS_AFTER_CLOSING") == Some("on");
        assert_eq!(STAYS, cfg!(target_os = "macos") && asked);
        assert!(is_on("on") && !is_on("off") && !is_on(""));
    }

    #[test]
    fn a_person_is_told_once_that_atlas_stays() {
        let app_data = TestFolder::canonical("stays-told");
        assert!(is_first_time(&app_data));
        assert!(!is_first_time(&app_data));
        assert!(!is_first_time(&app_data.join("gone")), "nor every time");
    }

    #[test]
    fn a_page_with_nothing_to_lose_goes_at_once() {
        let mut standing = Standing::default();
        assert!(!standing.close(false));
        assert_eq!(standing.page, Page::Gone(1));
    }

    #[test]
    fn a_page_that_holds_words_or_runs_a_schedule_is_hidden_until_it_does_not() {
        for (holds, runs) in [(true, false), (false, true)] {
            let mut standing = scheduled(NOON + 1, runs);
            assert!(standing.close(holds));
            assert!(!standing.is_done(1, holds, time_of(NOON)));
            standing.schedules.is_running = false;
            assert!(standing.is_done(1, false, time_of(NOON)));
        }
    }

    #[test]
    fn a_window_that_was_opened_again_is_left_alone() {
        let mut standing = Standing::default();
        standing.close(true);
        standing.page = Page::Shown;
        assert!(!standing.is_done(1, false, time_of(NOON)));
        standing.close(true);
        assert!(!standing.is_done(1, false, time_of(NOON)), "the first wait");
        assert!(standing.is_done(2, false, time_of(NOON)));
    }

    #[test]
    fn a_page_made_for_a_schedule_waits_for_its_start_but_not_for_ever() {
        let mut standing = scheduled(NOON, false);
        standing.close(true);
        assert!(!standing.is_done(1, false, time_of(NOON)));
        standing.waited = true;
        assert!(standing.is_done(1, false, time_of(NOON)));
        assert!(
            standing.close(true) && !standing.waited,
            "a wait of its own"
        );
    }

    #[test]
    fn the_page_is_made_at_the_next_schedule_and_later_for_one_that_would_not_start() {
        assert_eq!(Standing::default().wakes(time_of(NOON)), None);
        let next = scheduled(NOON + 60_000, false);
        assert_eq!(next.wakes(time_of(NOON)), Some(time_of(NOON + 60_000)));
        let late = scheduled(NOON - 1, false).wakes(time_of(NOON));
        assert_eq!(late, Some(time_of(NOON) + TRIED_AGAIN_AFTER));
    }
}
