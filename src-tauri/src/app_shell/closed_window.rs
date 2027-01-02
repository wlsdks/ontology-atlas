//! What Atlas does once its window is closed: it stays, for the menu bar item, and gives back what the
//! page took. A page that still holds words or runs something is only hidden, and goes when it no
//! longer does. Asking for the window makes a new one, at the same place. The clock of the schedules is
//! in the page, so the page leaves the time of the next one behind and is made anew for it, unseen.
//!
//! On a Mac and on Windows, there once its icon stands beside the clock. Where nothing offers a way back to
//! the window, closing it ends Atlas.

use std::num::NonZeroU32;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use machine_calls::process_key::ProcessKey;
use serde::Deserialize;
use tauri::{AppHandle, Manager, Runtime, WebviewUrl};

use super::language::Language;
use super::quit::QuitQuestion;
use super::window::show_main_window;
use last_said::{ComesOut, LastSaid};

mod last_said;
use crate::MAIN_WINDOW_LABEL;

/// Windows gets its way back as the icon comes to stand there. The page asks the same
/// (`src/shared/lib/desktop-shell/stays-after-closing.ts`).
const STAYS: bool = cfg!(target_os = "macos");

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
/// Each time it is refused anew it waits twice as long, up to this.
const TRIED_AT_LEAST_EVERY: Duration = Duration::from_hours(8);
/// A window that is hidden in full screen leaves an empty, black space behind, so it leaves that first.
const LEAVES_FULL_SCREEN: Duration = Duration::from_millis(1500);
/// A window that was asked for while it went is made once it has.
const HAS_GONE: Duration = Duration::from_millis(100);
/// The clock that a wait is counted by stands still while the Mac sleeps, so a long one is counted anew.
const LONGEST_SLEEP: Duration = Duration::from_mins(5);
/// The computer is busy as a person logs in, and its network is not there yet.
#[cfg(any(target_os = "macos", test))]
const LOGIN_SETTLES: Duration = Duration::from_mins(1);

/// The file whose presence says that the person was told that Atlas stays.
#[cfg(any(target_os = "macos", windows, test))]
const TOLD: &str = "stays-after-closing-told";

/// What the page says for the time in which nobody looks.
#[expect(clippy::struct_excessive_bools, reason = "each is a choice of its own")]
#[derive(Debug, Clone, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Said {
    /// `None` until the page has read them: that is not the same as having none.
    schedules: Option<Schedules>,
    /// An agent may write in a folder, or an update is being installed, and would be cut off.
    is_at_work: bool,
    kept: Kept,
    /// The version of Atlas that this run has installed, and that a restart brings.
    installed_update: Option<String>,
    /// The person chose that closing the window ends Atlas.
    ends_with_window: bool,
    /// The person wants a notice of a session that waits for long.
    tells_of_waits: bool,
    /// They want one of a session that ends work this long.
    tells_of_work_over_minutes: Option<NonZeroU32>,
    /// They want one as a task started in Atlas ends its work, at once or after that long.
    tells_of_task_ends: bool,
    notices_sound: bool,
    /// The Mac does not sleep by itself while an agent works.
    keeps_awake: bool,
    comes_out: ComesOut,
    /// The one its window shows, which the menu bar speaks too. `None` until the page knows it.
    language: Option<Language>,
    /// The schedule that ran last in this page and has something to say.
    #[serde(default)]
    last_run: Option<LastRun>,
}

/// The schedule that ran last in this page, where its end has something to say.
#[cfg_attr(test, derive(ts_rs::TS))]
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub(crate) struct LastRun {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) result: RunResult,
    /// Of what there is to check or to read.
    pub(crate) count: u32,
}

#[cfg_attr(test, derive(ts_rs::TS))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum RunResult {
    Failed,
    ToCheck,
    ToRead,
}

#[cfg(target_os = "macos")]
impl Said {
    pub(super) const fn kept(&self) -> Kept {
        self.kept
    }
}

/// What goes on or waits in the hidden page, as the question before a quit counts it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
pub(crate) struct Kept {
    pub(super) terminals: usize,
    pub(super) chats: usize,
    /// Words the person typed and neither saved nor sent.
    pub(super) words: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Schedules {
    is_running: bool,
    /// When the next is due, in milliseconds since 1970.
    next_at: Option<u64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
enum Page {
    #[default]
    Shown,
    /// It runs in a hidden window. The number tells one closing from the next.
    Hidden(u64),
    /// There is no page, or its window is on its way out.
    Gone(u64),
}

#[expect(clippy::struct_excessive_bools, reason = "each is a fact of its own")]
#[derive(Debug, Default)]
struct Standing {
    page: Page,
    /// The icon that opens the window again stands beside the clock of Windows.
    has_icon: bool,
    closings: u64,
    said: Said,
    /// The time of the next schedule as a page last knew it.
    next: Option<SystemTime>,
    /// How often in a row a page was made for a schedule that did not start.
    refused: u32,
    /// The hidden page waited long enough for a schedule that is due, or to read them.
    waited: bool,
    /// The window was asked for while it was on its way out.
    is_wanted: bool,
    /// Where the page was, without a folder if it had none open.
    left: Option<Left>,
    /// macOS opened Atlas at login, and nobody asked for a window yet.
    is_unopened: bool,
    /// Atlas ends once no agent works. The number tells one such plan from the next.
    leaves: Option<u64>,
    #[cfg(target_os = "macos")]
    plans: u64,
    last_kept: Option<LastSaid>,
    /// WebKit's processes that served the page.
    helpers: Vec<ProcessKey>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Left {
    address: PathBuf,
    had_folder: bool,
}

impl Standing {
    #[cfg(any(target_os = "macos", windows, test))]
    fn remember(&mut self, last: LastSaid) {
        self.said.ends_with_window = last.ends_with_window;
        self.said.tells_of_waits = last.tells_of_waits;
        self.said.tells_of_work_over_minutes = last.tells_of_work_over_minutes;
        self.said.tells_of_task_ends = last.tells_of_task_ends;
        self.said.notices_sound = last.notices_sound;
        self.said.keeps_awake = last.keeps_awake;
        self.said.comes_out = last.comes_out;
        self.said.language = last.language;
        self.next = last.next_at.map(time_of);
    }

    /// Says when a page is made for the next schedule, also for one that passed while the Mac was off.
    #[cfg(any(target_os = "macos", test))]
    fn starts_unopened(&mut self, now: SystemTime) -> Option<SystemTime> {
        self.page = Page::Gone(self.closings);
        self.is_unopened = true;
        self.next.map(|next| next.max(now + LOGIN_SETTLES))
    }

    /// Whether Atlas goes on without its window. A person who has it end with the window has not seen one
    /// yet after a start at login, so what ran unseen there ends nothing.
    const fn stays(&self) -> bool {
        (STAYS || self.has_icon)
            && (self.is_unopened
                || self.leaves.is_some()
                || self.is_wanted
                || !self.said.ends_with_window)
    }

    fn hear(&mut self, said: Said) {
        if let Some(schedules) = said.schedules {
            self.next = schedules.next_at.map(time_of);
        }
        let earlier = std::mem::replace(&mut self.said, said);
        self.said.installed_update = self
            .said
            .installed_update
            .take()
            .or(earlier.installed_update);
        self.said.language = self.said.language.or(earlier.language);
    }

    /// A page that loads has said nothing yet of what it holds. What the person chose stands.
    fn forget_page(&mut self) {
        self.said.schedules = None;
        self.said.is_at_work = false;
        self.said.kept = Kept::default();
    }

    /// For the next start.
    fn last_said(&self) -> LastSaid {
        LastSaid {
            ends_with_window: self.said.ends_with_window,
            tells_of_waits: self.said.tells_of_waits,
            tells_of_work_over_minutes: self.said.tells_of_work_over_minutes,
            tells_of_task_ends: self.said.tells_of_task_ends,
            notices_sound: self.said.notices_sound,
            keeps_awake: self.said.keeps_awake,
            comes_out: self.said.comes_out,
            language: self.said.language,
            next_at: self.next.map(epoch_ms_of),
        }
    }

    /// Whether it differs from what was last kept in this run. What the first page says is always new.
    fn has_news_to_keep(&mut self) -> bool {
        let now = Some(self.last_said());
        std::mem::replace(&mut self.last_kept, now) != now
    }

    /// Whether something would be cut off with the page.
    fn is_busy(&self, holds: bool) -> bool {
        let runs = self.said.schedules.is_some_and(|it| it.is_running);
        holds || runs || self.said.is_at_work
    }

    /// The window closes. `true`: its page is hidden and not let go.
    fn close(&mut self, holds: bool) -> bool {
        self.closings += 1;
        let is_hidden = self.is_busy(holds) || self.said.schedules.is_none();
        self.waited = false;
        self.is_wanted = false;
        self.page = if is_hidden {
            Page::Hidden(self.closings)
        } else {
            Page::Gone(self.closings)
        };
        is_hidden
    }

    /// Whether the hidden page of closing `number` has nothing left to do.
    fn is_done(&self, number: u64, holds: bool, now: SystemTime) -> bool {
        let is_due = self.next.is_some_and(|next| next <= now);
        let has_read = self.said.schedules.is_some();
        self.page == Page::Hidden(number)
            && !self.is_busy(holds)
            && (self.waited || (has_read && !is_due))
    }

    /// When a page is made for the next schedule.
    fn wakes(&mut self, now: SystemTime) -> Option<SystemTime> {
        let next = self.next?;
        if next > now {
            self.refused = 0;
            return Some(next);
        }
        let longer = 2_u32.saturating_pow(self.refused);
        self.refused += 1;
        let after = TRIED_AGAIN_AFTER.saturating_mul(longer);
        Some(now + after.min(TRIED_AT_LEAST_EVERY))
    }

    /// Whether the page runs nothing and holds no words. One that has not read its schedules may be about
    /// to start one.
    #[cfg(any(target_os = "macos", test))]
    fn is_page_done(&self, now: SystemTime) -> bool {
        let Kept { chats, words, .. } = self.said.kept;
        let has_read = self.said.schedules.is_some() || self.waited;
        // One that waits for room on the computer starts within a minute of getting it.
        let is_due = !self.waited && self.next.is_some_and(|next| next <= now);
        // The page also counts its open terminals as held, and an agent in one may be done.
        has_read && !is_due && !self.is_busy(false) && chats == 0 && !words
    }

    /// The window is asked for. `Some`: it is gone, and stood as this says.
    fn is_asked_for(&mut self, has_window: bool) -> Option<Page> {
        self.leaves = None;
        let before = self.page;
        if matches!(before, Page::Gone(_)) && has_window {
            self.is_wanted = true;
            return None;
        }
        // A window that is made ends this once it stands, since what it opens on depends on it.
        self.is_unopened &= matches!(before, Page::Gone(_));
        self.page = Page::Shown;
        matches!(before, Page::Gone(_)).then_some(before)
    }
}

/// The folder open in the window, handed over by the root.
type HasFolder<R> = fn(&AppHandle<R>) -> bool;

pub(crate) struct ClosedWindow<R: Runtime = tauri::Wry> {
    standing: Mutex<Standing>,
    /// Held while what was said is written, so that the last word is the one that stays.
    keeping: Mutex<()>,
    makes_one: Mutex<()>,
    has_folder: HasFolder<R>,
}

impl<R: Runtime> ClosedWindow<R> {
    pub(crate) fn new(has_folder: HasFolder<R>) -> Self {
        Self {
            standing: Mutex::default(),
            keeping: Mutex::default(),
            makes_one: Mutex::default(),
            has_folder,
        }
    }

    fn standing(&self) -> MutexGuard<'_, Standing> {
        self.standing.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Whether closing the window leaves Atlas running.
pub(crate) fn stays<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.state::<ClosedWindow<R>>().standing().stays()
}

/// From now on the person can open the window again without starting Atlas anew.
#[cfg(windows)]
pub(crate) fn has_a_way_back(app: &AppHandle) {
    app.state::<ClosedWindow>().standing().has_icon = true;
}

/// Before any page of this run speaks, what the last one of an earlier run said stands.
#[cfg(any(target_os = "macos", windows))]
pub(crate) fn remembers(app: &AppHandle) {
    if is_checked_run() {
        return;
    }
    let app_data = app.path().app_data_dir().ok();
    if let Some(last) = app_data.and_then(|app_data| last_said::kept(&app_data)) {
        app.state::<ClosedWindow>().standing().remember(last);
    }
}

/// Atlas starts with no window, as if it had been closed.
#[cfg(target_os = "macos")]
pub(crate) fn starts_unopened(app: &AppHandle) {
    let closed = app.state::<ClosedWindow>();
    let mut standing = closed.standing();
    let wakes = standing.starts_unopened(SystemTime::now());
    let number = standing.closings;
    drop(standing);
    if let Some(at) = wakes {
        wake_at(app, number, at);
    }
}

/// From now on Atlas ends once no agent works; answers the number of this plan.
#[cfg(target_os = "macos")]
pub(super) fn leaves_when_done(app: &AppHandle) -> u64 {
    let closed = app.state::<ClosedWindow>();
    let mut standing = closed.standing();
    standing.plans += 1;
    standing.leaves = Some(standing.plans);
    standing.plans
}

#[cfg(target_os = "macos")]
pub(super) fn leaves(app: &AppHandle) -> Option<u64> {
    app.state::<ClosedWindow>().standing().leaves
}

#[cfg(target_os = "macos")]
pub(super) fn is_page_done(app: &AppHandle) -> bool {
    let closed = app.state::<ClosedWindow>();
    closed.standing().is_page_done(SystemTime::now())
}

/// A run that checks the app has a page of its own, which speaks for nobody.
fn is_checked_run() -> bool {
    std::env::var_os(crate::WEBVIEW_VERIFY_ENV).is_some()
}

/// Whether macOS opened Atlas at login, and nobody asked for a window yet.
pub(crate) fn is_unopened(app: &AppHandle) -> bool {
    app.state::<ClosedWindow>().standing().is_unopened
}

/// Whether the person closed the window and did not ask for it since.
pub(crate) fn is_closed(app: &AppHandle) -> bool {
    app.state::<ClosedWindow>().standing().page != Page::Shown
}

/// Whether a session that waits for long is told by a notice.
#[cfg(target_os = "macos")]
pub(crate) fn tells_of_waits(app: &AppHandle) -> bool {
    let closed = app.state::<ClosedWindow>();
    STAYS && closed.standing().said.tells_of_waits
}

/// How long work took of whose end a notice tells. `None`: of no work.
#[cfg(target_os = "macos")]
pub(crate) fn tells_of_work_over(app: &AppHandle) -> Option<Duration> {
    let closed = app.state::<ClosedWindow>();
    let minutes = closed.standing().said.tells_of_work_over_minutes?;
    Some(Duration::from_mins(minutes.get().into()))
}

/// How long a task of Atlas worked of whose end a notice tells. `None`: of no task.
#[cfg(target_os = "macos")]
pub(crate) fn tells_of_tasks_over(app: &AppHandle) -> Option<Duration> {
    let closed = app.state::<ClosedWindow>();
    let tells = closed.standing().said.tells_of_task_ends;
    tells.then(|| tells_of_work_over(app).unwrap_or_default())
}

#[cfg(target_os = "macos")]
pub(crate) fn notices_sound(app: &AppHandle) -> bool {
    app.state::<ClosedWindow>().standing().said.notices_sound
}

#[cfg(target_os = "macos")]
pub(crate) fn keeps_awake(app: &AppHandle) -> bool {
    app.state::<ClosedWindow>().standing().said.keeps_awake
}

/// The one the window shows, or last showed in an earlier run.
#[cfg(any(target_os = "macos", windows))]
pub(super) fn language<R: Runtime>(app: &AppHandle<R>) -> Option<Language> {
    app.state::<ClosedWindow<R>>().standing().said.language
}

#[cfg(any(target_os = "macos", windows))]
pub(crate) fn comes_out(app: &AppHandle) -> ComesOut {
    app.state::<ClosedWindow>().standing().said.comes_out
}

/// What the page has for Moru to bring.
#[cfg(target_os = "macos")]
pub(crate) struct ToldByPage {
    pub(crate) installed_update: Option<String>,
    pub(crate) last_run: Option<LastRun>,
}

#[cfg(target_os = "macos")]
pub(crate) fn told_by_page(app: &AppHandle) -> ToldByPage {
    let closed = app.state::<ClosedWindow>();
    let standing = closed.standing();
    ToldByPage {
        installed_update: standing.said.installed_update.clone(),
        last_run: standing.said.last_run.clone(),
    }
}

/// Whether the file `told` is not in this folder yet. It says so once: of a folder that takes no file it says
/// no, so that nobody is told at every closing.
#[cfg(any(target_os = "macos", windows, test))]
pub(super) fn is_first_time(app_data: &std::path::Path, told: &str) -> bool {
    let told = app_data.join(told);
    let file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(told);
    file.is_ok()
}

/// Under the menu bar item: that Atlas stays, the first time, and what goes on there, each time.
#[cfg(target_os = "macos")]
fn tells_what_stays(app: &AppHandle, kept: Kept) {
    if leaves(app).is_some() {
        super::tray::says_when_it_ends(app);
        return;
    }
    let first = app.path().app_data_dir().ok();
    let first = first.filter(|app_data| is_first_time(app_data, TOLD));
    let was_shown = super::tray::says_what_stays(app, first.is_some(), kept);
    if let Some(app_data) = first
        && !was_shown
    {
        let _ = std::fs::remove_file(app_data.join(TOLD));
    }
}

/// By a notice, the first time: the icon may be among those that Windows folds away.
#[cfg(windows)]
fn tells_what_stays(app: &AppHandle, _: Kept) {
    use super::outside_window::words::Phrase;
    use tauri_plugin_notification::Notification;

    let app_data = app.path().app_data_dir().ok();
    if app_data.is_some_and(|app_data| is_first_time(&app_data, TOLD))
        && let Some(notices) = app.try_state::<Notification<tauri::Wry>>()
    {
        let says = Phrase::StaysByTheClock.say(language(app).unwrap_or(Language::English));
        let notice = notices.builder().title("Ontology Atlas").body(says);
        if let Err(error) = notice.show() {
            log::warn!("closed window: it was not said that Atlas stays: {error}");
        }
    }
}

#[cfg(not(any(target_os = "macos", windows)))]
fn tells_what_stays(_: &AppHandle, _: Kept) {}

/// The person closed the window. `true` when it must not go, as its page still has something to do.
pub(crate) fn hides(app: &AppHandle) -> bool {
    keep_place_of_window(app);
    let holds = app.state::<QuitQuestion>().holds();
    let closed = app.state::<ClosedWindow>();
    let left = left_by(app, closed.has_folder);
    let mut standing = closed.standing();
    // A page that has not read its folder yet returns to the one it was opening.
    let opens = standing.said.schedules.is_none() && had_folder(standing.left.as_ref());
    standing.left = left.map(|left| Left {
        had_folder: left.had_folder || opens,
        ..left
    });
    let is_hidden = standing.close(holds);
    let number = standing.closings;
    let kept = standing.said.kept;
    drop(standing);
    tells_what_stays(app, kept);
    if is_hidden {
        hide_window(app, number);
        waits_for_what_is_due(app, number);
    } else {
        note_helpers(app);
    }
    is_hidden
}

fn had_folder(left: Option<&Left>) -> bool {
    left.is_some_and(|left| left.had_folder)
}

fn hide_window(app: &AppHandle, number: u64) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
        return;
    };
    if !window.is_fullscreen().unwrap_or(false) {
        let _ = window.hide();
        return;
    }
    let _ = window.set_fullscreen(false);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(LEAVES_FULL_SCREEN).await;
        if app.state::<ClosedWindow>().standing().page == Page::Hidden(number) {
            let _ = window.hide();
        }
    });
}

fn left_by<R: Runtime>(app: &AppHandle<R>, has_folder: HasFolder<R>) -> Option<Left> {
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

/// A page loads, also anew in a hidden window whose page had crashed.
pub(crate) fn page_loads<R: Runtime>(app: &AppHandle<R>) {
    let closed = app.state::<ClosedWindow<R>>();
    let mut standing = closed.standing();
    standing.forget_page();
    let page = standing.page;
    drop(standing);
    if let Page::Hidden(number) = page {
        goes_if_done(app, number);
    }
}

/// The page said something new of itself, or that it holds nothing any more.
pub(crate) fn page_said<R: Runtime>(app: &AppHandle<R>, said: Said) {
    let closed = app.state::<ClosedWindow<R>>();
    let mut standing = closed.standing();
    #[cfg(target_os = "macos")]
    let before = standing.said.language;
    standing.hear(said);
    let page = standing.page;
    let is_news = standing.has_news_to_keep();
    #[cfg(target_os = "macos")]
    let speaks_another = standing.said.language != before;
    drop(standing);
    #[cfg(target_os = "macos")]
    if speaks_another {
        super::control_tower::draws_again(app);
    }
    if is_news {
        #[cfg(target_os = "macos")]
        super::keeps_awake::looks_again(app);
        keeps_what_was_said(app);
    }
    if let Page::Hidden(number) = page {
        goes_if_done(app, number);
    }
}

fn keeps_what_was_said<R: Runtime>(app: &AppHandle<R>) {
    if is_checked_run() {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let Ok(app_data) = app.path().app_data_dir() else {
            return;
        };
        let closed = app.state::<ClosedWindow<R>>();
        let _in_turn = closed
            .keeping
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let said = closed.standing().last_said();
        if let Err(error) = last_said::keep(&app_data, said) {
            log::warn!("closed window: what the page said could not be kept: {error}");
        }
    });
}

fn goes_if_done<R: Runtime>(app: &AppHandle<R>, number: u64) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(RESTS_BEFORE_IT_GOES).await;
        let main = app.clone();
        // There no one can ask for the window between the two steps.
        let _ = app.run_on_main_thread(move || lets_go(&main, number));
    });
}

fn lets_go<R: Runtime>(app: &AppHandle<R>, number: u64) {
    let holds = app.state::<QuitQuestion>().holds();
    let closed = app.state::<ClosedWindow<R>>();
    let left = left_by(app, closed.has_folder);
    {
        let mut standing = closed.standing();
        if !standing.is_done(number, holds, SystemTime::now()) {
            return;
        }
        standing.page = Page::Gone(number);
        let had = had_folder(standing.left.as_ref());
        // The first window a person opens starts as after any start, wherever an unseen page was.
        if let Some(left) = left.filter(|_| !standing.is_unopened) {
            standing.left = Some(Left {
                had_folder: left.had_folder || had,
                ..left
            });
        }
    }
    note_helpers(app);
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL)
        && let Err(error) = window.destroy()
    {
        log::warn!("closed window: its page stays: {error}");
    }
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
    let mut standing = closed.standing();
    let Page::Gone(number) = standing.page else {
        return;
    };
    if std::mem::take(&mut standing.is_wanted) {
        drop(standing);
        opens_once_gone(app);
        return;
    }
    let wakes = standing.wakes(SystemTime::now());
    drop(standing);
    let ending = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(HELPERS_STAY).await;
        let closed = ending.state::<ClosedWindow>();
        // Held while they end, so that no window opens on a process that is about to go.
        let mut standing = closed.standing();
        if standing.page == Page::Gone(number) {
            end_helpers(&std::mem::take(&mut standing.helpers));
        }
    });
    if let Some(at) = wakes {
        wake_at(app, number, at);
    }
}

fn opens_once_gone(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(HAS_GONE).await;
        let main = app.clone();
        makes_windows(&app, move || show_main_window(&main));
    });
}

/// Where a window may be made: on a Mac on the main thread alone, on Windows anywhere else, since WebView2
/// answers to the main thread, which would wait for it, and there one at a time: of two presses at once the
/// second finds the window of the first.
pub(super) fn makes_windows(app: &AppHandle, makes: impl FnOnce() + Send + 'static) {
    if cfg!(windows) {
        let main = app.clone();
        tauri::async_runtime::spawn_blocking(move || {
            let closed = main.state::<ClosedWindow>();
            let _alone = closed
                .makes_one
                .lock()
                .unwrap_or_else(PoisonError::into_inner);
            makes();
        });
    } else {
        let _ = app.run_on_main_thread(makes);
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
        makes_windows(&app, move || opens_unseen(&main, number));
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

/// Only WebKit's processes that serve this page. An app that was started from a terminal in Atlas is one
/// macOS holds Atlas answerable for as well, and has such processes of its own.
#[cfg(target_os = "macos")]
fn note_helpers<R: Runtime>(app: &AppHandle<R>) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
        return;
    };
    let app = app.clone();
    let _ = window.with_webview(move |webview| {
        let named = super::system_calls::macos::webview::processes_of(&webview);
        let helpers = machine_calls::macos::processes::webkit_among(&named);
        app.state::<ClosedWindow<R>>().standing().helpers = helpers;
    });
}

#[cfg(not(target_os = "macos"))]
fn note_helpers<R: Runtime>(_: &AppHandle<R>) {}

#[cfg(target_os = "macos")]
fn end_helpers(helpers: &[ProcessKey]) {
    let ended = machine_calls::macos::processes::end_webkit(helpers);
    log::info!("closed window: {ended} processes of WebKit ended");
}

#[cfg(not(target_os = "macos"))]
fn end_helpers(_: &[ProcessKey]) {}

/// Makes the window anew if it is gone, and says whether it did.
pub(crate) fn brings_back(app: &AppHandle) -> bool {
    let closed = app.state::<ClosedWindow>();
    let has_window = app.get_webview_window(MAIN_WINDOW_LABEL).is_some();
    let before = closed.standing().is_asked_for(has_window);
    // Its panel may have offered a way back from a plan that is over now.
    #[cfg(target_os = "macos")]
    super::control_tower::draws_again(app);
    let Some(before) = before else {
        return false;
    };
    let is_made = makes_window(app, true);
    if !is_made {
        closed.standing().page = before;
    }
    is_made
}

/// Tells the page that it returns: whether to open the folder it had without asking which, and what
/// this run of Atlas has installed (`src/shared/lib/desktop-shell/window-returns.ts`).
fn returns(had_folder: bool, installed_update: Option<&str>) -> String {
    let returns = serde_json::json!({
        "hadFolder": had_folder,
        "installedUpdate": installed_update,
    });
    format!("Object.defineProperty(window, 'atlasReturns', {{ value: {returns} }});")
}

fn makes_window(app: &AppHandle, is_seen: bool) -> bool {
    let windows = &app.config().app.windows;
    let Some(config) = windows.iter().find(|one| one.label == MAIN_WINDOW_LABEL) else {
        return false;
    };
    let mut config = config.clone();
    config.visible &= is_seen;
    config.focus &= is_seen;
    let (left, installed, is_first) = {
        let closed = app.state::<ClosedWindow>();
        let standing = closed.standing();
        (
            standing.left.clone(),
            standing.said.installed_update.clone(),
            standing.is_unopened,
        )
    };
    let script = match (is_first, is_seen) {
        // The first window of a run starts as after any start, and returns to nothing.
        (true, true) => String::new(),
        // The time that is due is of the folder that was open last, so nobody is asked which.
        (true, false) => returns(true, None),
        (false, _) => returns(had_folder(left.as_ref()), installed.as_deref()),
    };
    if let Some(left) = left {
        config.url = WebviewUrl::App(left.address);
    }
    let made = tauri::WebviewWindowBuilder::from_config(app, &config)
        .and_then(|new| new.initialization_script(script).build());
    match &made {
        Ok(_) => app.state::<ClosedWindow>().standing().is_unopened &= !is_seen,
        Err(error) => log::error!("closed window: it could not be opened again: {error}"),
    }
    made.is_ok()
}

/// Makes the window of an ordinary start as Tauri would have made it.
#[cfg(target_os = "macos")]
pub(crate) fn makes_first_window(app: &AppHandle) -> tauri::Result<()> {
    for config in &app.config().app.windows {
        tauri::WebviewWindowBuilder::from_config(app, config)?.build()?;
    }
    Ok(())
}

/// The next window opens where this one stood, as after a start.
fn keep_place_of_window(app: &AppHandle) {
    use tauri_plugin_window_state::AppHandleExt;
    // It runs without that plugin.
    if is_checked_run() {
        return;
    }
    if let Err(error) = app.save_window_state(crate::WINDOW_STATE_FLAGS) {
        log::warn!("closed window: its place was not kept: {error}");
    }
}

/// A time as the page says it, in milliseconds since 1970.
fn time_of(epoch_ms: u64) -> SystemTime {
    UNIX_EPOCH + Duration::from_millis(epoch_ms)
}

fn epoch_ms_of(time: SystemTime) -> u64 {
    let since = time.duration_since(UNIX_EPOCH).unwrap_or_default();
    u64::try_from(since.as_millis()).unwrap_or(u64::MAX)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_folder::TestFolder;

    const NOON: u64 = 1_798_200_000_000;

    fn said(next_at: Option<u64>, is_running: bool) -> Said {
        Said {
            schedules: Some(Schedules {
                is_running,
                next_at,
            }),
            ..Said::default()
        }
    }

    fn scheduled(next: u64, is_running: bool) -> Standing {
        let mut standing = Standing::default();
        standing.hear(said(Some(next), is_running));
        standing
    }

    fn without_schedules() -> Standing {
        let mut standing = Standing::default();
        standing.hear(said(None, false));
        standing
    }

    #[test]
    fn a_start_at_login_has_no_window_until_one_is_asked_for() {
        let mut standing = Standing::default();
        let last = LastSaid {
            tells_of_waits: true,
            ..LastSaid::default()
        };
        standing.remember(last);
        assert_eq!(standing.starts_unopened(time_of(NOON)), None, "nothing due");
        assert_ne!(standing.page, Page::Shown);
        assert_eq!(standing.last_said(), last, "no page said it anew yet");
        assert!(standing.is_asked_for(false).is_some(), "a window is made");
        assert_eq!(standing.page, Page::Shown);
    }

    #[test]
    fn a_schedule_known_before_the_mac_was_off_runs_with_no_window() {
        let minute = LOGIN_SETTLES.as_secs() * 1000;
        for (next, wakes) in [
            (NOON - 5 * minute, NOON + minute),
            (NOON + 5 * minute, NOON + 5 * minute),
        ] {
            let mut standing = Standing::default();
            standing.remember(LastSaid {
                next_at: Some(next),
                ..LastSaid::default()
            });
            let at = standing.starts_unopened(time_of(NOON));
            assert_eq!(at, Some(time_of(wakes)), "{next}");
            assert_eq!(standing.last_said().next_at, Some(next));
        }
    }

    #[test]
    fn closing_keeps_atlas_only_where_something_offers_a_way_back() {
        let mut standing = Standing::default();
        assert_eq!(standing.stays(), STAYS);
        standing.has_icon = true;
        assert!(standing.stays());
        standing.said.ends_with_window = true;
        assert!(!standing.stays(), "the person chose that it ends");
    }

    #[test]
    fn what_ran_unseen_after_a_login_does_not_end_atlas_with_its_page() {
        let mut standing = Standing::default();
        standing.remember(LastSaid {
            ends_with_window: true,
            ..LastSaid::default()
        });
        assert!(!standing.stays());
        standing.starts_unopened(time_of(NOON));
        standing.close(true);
        assert_eq!(standing.stays(), STAYS);
        standing.is_asked_for(true);
        assert!(!standing.stays(), "the person has the window now");
    }

    #[test]
    fn a_plan_to_end_keeps_atlas_until_then_and_the_window_ends_the_plan() {
        let mut standing = scheduled(NOON, false);
        let before = time_of(NOON - 1);
        standing.said.ends_with_window = true;
        standing.leaves = Some(1);
        assert!(!standing.is_page_done(time_of(NOON)), "one is due");
        assert_eq!(standing.stays(), STAYS, "it is not over with the window");
        assert!(standing.is_page_done(before));
        standing.said.kept.terminals = 1;
        assert!(standing.is_page_done(before), "an agent in it may be done");
        standing.said.kept.chats = 1;
        assert!(!standing.is_page_done(before));
        standing.said.kept = Kept::default();
        standing.said.schedules = None;
        assert!(!standing.is_page_done(before), "one may be about to start");
        standing.close(true);
        standing.is_asked_for(true);
        assert_eq!(standing.leaves, None);
        standing.is_wanted = true;
        assert_eq!(standing.stays(), STAYS, "the window is on its way back");
    }

    #[test]
    fn what_a_first_page_says_is_kept_and_then_only_changes() {
        let mut standing = Standing::default();
        assert!(standing.has_news_to_keep(), "the file may say otherwise");
        assert!(!standing.has_news_to_keep());
        standing.said.tells_of_waits = true;
        assert!(standing.has_news_to_keep());
        standing.hear(Said {
            tells_of_waits: true,
            ..said(Some(NOON), false)
        });
        assert!(standing.has_news_to_keep(), "a time to wake at");
        standing.said.language = Some(Language::Korean);
        assert!(standing.has_news_to_keep(), "another language");
        standing.forget_page();
        assert!(!standing.has_news_to_keep(), "a page that loads keeps it");
        standing.hear(said(Some(NOON), false));
        assert_eq!(
            standing.last_said().language,
            Some(Language::Korean),
            "it does not know its language yet"
        );
    }

    /// Making a window needs a live event loop, so the ways to one at a start are pinned in code.
    #[test]
    fn a_start_at_login_makes_no_window_and_a_checked_run_keeps_its_own_storage() {
        let app: String = include_str!("../lib.rs").split_whitespace().collect();
        for road in [
            "ifstarts_without_a_window()||is_login{app_shell::closed_window::starts_unopened(app.handle());}else{app_shell::closed_window::makes_first_window(app.handle())?;}",
            "if!app_shell::closed_window::is_unopened(app.handle()){show_main_window(app.handle());}",
            "RunEvent::Readyif!app_shell::closed_window::is_unopened(app_handle)=>{",
        ] {
            assert!(app.contains(road), "{road} is gone from the app");
        }
        assert_eq!(app.matches("makes_first_window(").count(), 1);
        let isolates = app.find("isolate_verify_webview_storage(context");
        assert!(isolates.is_some() && isolates < app.find("make_no_window(context"));
    }

    #[test]
    fn a_person_is_told_once_that_atlas_stays() {
        let app_data = TestFolder::canonical("stays-told");
        assert!(is_first_time(&app_data, TOLD));
        assert!(!is_first_time(&app_data, TOLD));
        assert!(
            !is_first_time(&app_data.join("gone"), TOLD),
            "nor every time"
        );
    }

    #[test]
    fn a_newer_told_file_is_kept_as_it_is() {
        let app_data = TestFolder::canonical("stays-told-newer");
        std::fs::write(app_data.join(TOLD), "of a newer Atlas").expect("a file");
        assert!(!is_first_time(&app_data, TOLD));
        let kept = std::fs::read_to_string(app_data.join(TOLD));
        assert_eq!(kept.expect("its words"), "of a newer Atlas");
    }

    #[test]
    fn a_page_with_nothing_to_lose_goes_at_once() {
        let mut standing = without_schedules();
        assert!(!standing.close(false));
        assert_eq!(standing.page, Page::Gone(1));
    }

    #[test]
    fn a_page_that_holds_words_or_runs_something_is_hidden_until_it_does_not() {
        let at_work = Said {
            is_at_work: true,
            ..said(Some(NOON + 1), false)
        };
        for (holds, now) in [
            (true, said(Some(NOON + 1), false)),
            (false, said(Some(NOON + 1), true)),
            (false, at_work),
        ] {
            let mut standing = Standing::default();
            standing.hear(now);
            assert!(standing.close(holds));
            assert!(!standing.is_done(1, holds, time_of(NOON)));
            standing.hear(said(Some(NOON + 1), false));
            assert!(standing.is_done(1, false, time_of(NOON)));
        }
    }

    #[test]
    fn a_window_that_was_opened_again_is_left_alone() {
        let mut standing = without_schedules();
        standing.close(true);
        assert_eq!(standing.is_asked_for(true), None);
        assert!(!standing.is_done(1, false, time_of(NOON)));
        standing.close(true);
        assert!(!standing.is_done(1, false, time_of(NOON)), "the first wait");
        assert!(standing.is_done(2, false, time_of(NOON)));
    }

    #[test]
    fn a_window_asked_for_while_it_goes_is_made_once_it_has() {
        let mut standing = without_schedules();
        standing.close(false);
        assert_eq!(standing.is_asked_for(true), None);
        assert!(standing.is_wanted && standing.page == Page::Gone(1));
        assert_eq!(standing.is_asked_for(false), Some(Page::Gone(1)));
        assert_eq!(standing.page, Page::Shown);
        assert_eq!(standing.is_asked_for(false), None, "never two");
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

    /// Other words of the page come before it has read its folder, and say nothing of the schedules.
    #[test]
    fn a_page_that_has_not_read_its_schedules_stays_and_the_time_known_before_is_kept() {
        let mut standing = scheduled(NOON + 1, false);
        standing.close(false);
        standing.forget_page();
        standing.hear(Said {
            tells_of_waits: true,
            ..Said::default()
        });
        assert!(standing.close(false), "closed before the folder was read");
        assert!(!standing.is_done(2, false, time_of(NOON)));
        assert_eq!(standing.wakes(time_of(NOON)), Some(time_of(NOON + 1)));
        standing.waited = true;
        assert!(standing.is_done(2, false, time_of(NOON)), "not for ever");
        standing.hear(said(None, false));
        assert_eq!(
            standing.wakes(time_of(NOON)),
            None,
            "read, and none is left"
        );
    }

    #[test]
    fn a_schedule_that_would_not_start_is_tried_ever_more_rarely() {
        assert_eq!(Standing::default().wakes(time_of(NOON)), None);
        let mut standing = scheduled(NOON - 1, false);
        let mut waits = || {
            let at = standing.wakes(time_of(NOON)).expect("a time");
            at.duration_since(time_of(NOON)).expect("later").as_secs() / 60
        };
        let minutes: Vec<_> = std::iter::repeat_with(&mut waits).take(6).collect();
        assert_eq!(minutes, [30, 60, 120, 240, 480, 480]);
        standing.hear(said(Some(NOON + 60_000), false));
        assert_eq!(standing.wakes(time_of(NOON)), Some(time_of(NOON + 60_000)));
        standing.hear(said(Some(NOON - 1), false));
        let anew = standing.wakes(time_of(NOON));
        assert_eq!(anew, Some(time_of(NOON) + TRIED_AGAIN_AFTER));
    }

    #[test]
    fn an_installed_update_is_known_to_every_later_page() {
        let mut standing = Standing::default();
        standing.hear(Said {
            installed_update: Some("2.20.0".into()),
            ..said(None, false)
        });
        standing.forget_page();
        standing.hear(Said::default());
        let installed = standing.said.installed_update.as_deref();
        assert_eq!(installed, Some("2.20.0"));
        assert_eq!(
            returns(true, installed),
            r#"Object.defineProperty(window, 'atlasReturns', { value: {"hadFolder":true,"installedUpdate":"2.20.0"} });"#
        );
    }
}

#[cfg(test)]
mod generated_types_tests;
