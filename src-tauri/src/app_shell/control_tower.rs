//! Keeps the control tower's answer true while Atlas runs, and hands each new one to the menu bar.
//! `tower-watch` decides when to look; here it gets what it reads.

mod long_waits;

use std::path::{Path, PathBuf};
use std::pin::pin;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use atlas_contract::Moment;
use futures_util::future::{Either, select};
use tauri::{AppHandle, Manager, Wry};
use tauri_plugin_notification::Notification;
use tokio::sync::{Notify, oneshot, watch};
use tokio::time::timeout_at;
use tower_watch::{NotAsked, Standing, Surroundings, ToldHome, TowerWatch};

use self::long_waits::LongWaits;
use super::closed_window::{leaves, tells_of_waits};
use super::tray::{self, Appearance, Notice};

/// How soon a menu that stood open is looked at again, to be drawn anew once it is closed.
const MENU_IS_LOOKED_AT_AGAIN: Duration = Duration::from_millis(500);

/// Has the menu drawn anew.
struct DrawsAgain(Arc<Notify>);

pub(super) fn draws_again(app: &AppHandle) {
    if let Some(draws) = app.try_state::<DrawsAgain>() {
        draws.0.notify_one();
    }
}

/// `None` in a run that has no menu bar item.
pub(super) fn standings(app: &AppHandle) -> Option<watch::Receiver<Standing>> {
    let watch = app.try_state::<Arc<TowerWatch>>()?;
    Some(watch.standings())
}

pub(super) fn looks_again(app: &AppHandle) {
    if let Some(watch) = app.try_state::<Arc<TowerWatch>>() {
        watch.look_again(Instant::now());
    }
}

/// Whether the last look read every list that says what each session does.
pub(super) fn knows_sessions(app: &AppHandle) -> bool {
    standings(app).is_some_and(|standings| standings.borrow().sessions.is_some())
}

pub(super) fn last_look_began(app: &AppHandle) -> Option<Instant> {
    app.try_state::<Arc<TowerWatch>>()?.last_look_began()
}

/// What the root hands over, so that this module names none of the others.
pub(crate) struct Sources {
    /// The settings folders of Claude Code whose sessions count.
    pub(crate) settings: fn() -> Vec<PathBuf>,
    /// Why their lists may not be asked for. Never waits.
    pub(crate) may_ask: fn() -> Result<(), NotAsked>,
    /// Asks for their lists, run in this working folder, unless the person has that off.
    pub(crate) lists: fn(&Path) -> Result<Vec<ToldHome>, NotAsked>,
    /// The folders the person chose.
    pub(crate) chosen: fn() -> Vec<PathBuf>,
    /// The worktrees of the repository a folder is the top of.
    pub(crate) worktrees_of: fn(&Path) -> Vec<PathBuf>,
    /// Has something called after the person switched the read of the lists on or off.
    pub(crate) when_switched: fn(Box<dyn Fn() + Send + Sync>),
    /// The folder open in the window.
    pub(crate) open_folder: fn(&AppHandle) -> Option<PathBuf>,
    /// Has something called after another folder was opened there, or closed.
    pub(crate) when_opened: fn(&AppHandle, Box<dyn Fn() + Send + Sync>),
    /// Whether the person looks at Atlas, where a notice would tell them nothing.
    pub(crate) is_in_front: fn(&AppHandle) -> bool,
    pub(crate) data_folder: PathBuf,
}

impl Surroundings for Sources {
    fn settings(&self) -> Vec<PathBuf> {
        (self.settings)()
    }

    fn may_ask(&self) -> Result<(), NotAsked> {
        (self.may_ask)()
    }

    fn lists(&self) -> Result<Vec<ToldHome>, NotAsked> {
        (self.lists)(&self.data_folder)
    }

    fn lies_at(&self, folder: &Path) -> Option<PathBuf> {
        ::confined_files::verbatim::canonicalize(folder).ok()
    }

    fn chosen(&self) -> Vec<PathBuf> {
        (self.chosen)()
    }

    fn worktrees_of(&self, folder: &Path) -> Vec<PathBuf> {
        (self.worktrees_of)(folder)
    }

    fn now(&self) -> Instant {
        Instant::now()
    }

    fn moment(&self) -> Moment {
        let now = ::confined_files::epoch_milliseconds(SystemTime::now());
        Moment::at_epoch_ms(now).expect("the clock is between the years 0 and 9999")
    }
}

/// Watches until Atlas ends. The menu bar shows what is known now, and each change of it.
pub(crate) fn watch_from_now_on(app: &AppHandle, sources: Sources) {
    let (when_switched, when_opened) = (sources.when_switched, sources.when_opened);
    let open_folder = sources.open_folder;
    let is_in_front = sources.is_in_front;
    let runtime = tauri::async_runtime::handle();
    let settings = sources.settings();
    let watch = Arc::new(TowerWatch::start(runtime.inner(), &settings, sources));
    let switched = Arc::clone(&watch);
    when_switched(Box::new(move || switched.look_again(Instant::now())));

    // The menu also turns on which folder is open, and on the day it is read.
    let draws_again = Arc::new(Notify::new());
    let (opened, draws) = (Arc::clone(&watch), Arc::clone(&draws_again));
    let tell = Box::new(move || {
        // It may be a folder whose sessions did not count before.
        opened.look_again(Instant::now());
        draws.notify_one();
    });
    when_opened(app, tell);
    let pointed_at = Arc::clone(&draws_again);
    tray::when_pointed_at(app, move || pointed_at.notify_one());

    app.manage(DrawsAgain(Arc::clone(&draws_again)));

    let mut standings = watch.standings();
    app.manage(watch);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut shown: Option<Appearance> = None;
        let mut long_waits = LongWaits::default();
        loop {
            let standing = standings.borrow_and_update().clone();
            // Counted whether or not one is wanted, so that a switch turned on tells nothing of old.
            let long = long_waits.follow(&standing.answer, Instant::now(), || is_in_front(&app));
            if !long.is_empty() && tells_of_waits(&app) {
                for project in &long {
                    if let Some(notice) = tray::notice(&standing, project) {
                        send(&app, notice);
                    }
                }
            }
            let open = open_folder(&app);
            let now = tray::appearance(&standing, open.as_deref(), leaves(&app).is_some());
            let mut waits_for_the_menu = false;
            if shown.as_ref() != Some(&now) {
                let (tells, told) = oneshot::channel();
                let (shown_in, next, before) = (app.clone(), now.clone(), shown.clone());
                // It fails only once the event loop has ended, and the menu bar item with it.
                let asked = app.run_on_main_thread(move || {
                    let _ = tells.send(tray::show(&shown_in, &next, before.as_ref()));
                });
                let Some(is_drawn) = asked.ok().zip(told.await.ok()).map(|((), drawn)| drawn)
                else {
                    return;
                };
                if is_drawn {
                    shown = Some(now);
                } else {
                    waits_for_the_menu = true;
                }
            }
            let next = pin!(standings.changed());
            let again = pin!(draws_again.notified());
            let news = select(next, again);
            let menu = waits_for_the_menu.then(|| Instant::now() + MENU_IS_LOOKED_AT_AGAIN);
            let due = menu.into_iter().chain(long_waits.due_at(Instant::now()));
            let ended = match due.min() {
                Some(due) => match timeout_at(due.into(), news).await {
                    Ok(news) => news,
                    Err(_) => continue,
                },
                None => news.await,
            };
            if let Either::Left((Err(_), _)) = ended {
                return;
            }
        }
    });
}

/// Hands the system a notice, which it may still not show. The feature that brings the plugin may be gone.
fn send(app: &AppHandle, notice: Notice) {
    let Some(plugin) = app.try_state::<Notification<Wry>>() else {
        return;
    };
    let notice = plugin.builder().title(notice.title).body(notice.body);
    if let Err(error) = notice.show() {
        log::warn!("menu bar: a long wait could not be told: {error}");
    }
}
