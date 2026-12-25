//! Keeps the control tower's answer true while Atlas runs, and hands each new one to the menu bar.
//! `tower-watch` decides when to look; here it gets what it reads.

use std::path::{Path, PathBuf};
use std::pin::pin;
use std::sync::Arc;
use std::time::{Instant, SystemTime};

use atlas_contract::Moment;
use futures_util::future::{Either, select};
use tauri::{AppHandle, Manager};
use tokio::sync::Notify;
use tower_watch::{NotAsked, Surroundings, ToldHome, TowerWatch};

use super::tray::{self, Appearance};

/// What the root hands over, so that this module names none of the others.
pub(crate) struct Sources {
    /// The settings folders of Claude Code whose sessions count.
    pub(crate) settings: fn() -> Vec<PathBuf>,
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
    pub(crate) data_folder: PathBuf,
}

impl Surroundings for Sources {
    fn settings(&self) -> Vec<PathBuf> {
        (self.settings)()
    }

    fn lists(&self) -> Result<Vec<ToldHome>, NotAsked> {
        (self.lists)(&self.data_folder)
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
    let (when_switched, open_folder) = (sources.when_switched, sources.open_folder);
    // The menu also turns on what is open in the window, and on which day it is read.
    let looks_again = Arc::new(Notify::new());
    let opened = Arc::clone(&looks_again);
    (sources.when_opened)(app, Box::new(move || opened.notify_one()));
    let pointed_at = Arc::clone(&looks_again);
    tray::when_pointed_at(app, move || pointed_at.notify_one());

    let runtime = tauri::async_runtime::handle();
    let settings = sources.settings();
    let watch = Arc::new(TowerWatch::start(runtime.inner(), &settings, sources));
    let switched = Arc::clone(&watch);
    when_switched(Box::new(move || switched.look_again(Instant::now())));
    let mut standings = watch.standings();
    app.manage(watch);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut shown: Option<Appearance> = None;
        loop {
            let standing = standings.borrow_and_update().clone();
            let now = tray::appearance(&standing, open_folder(&app).as_deref());
            if shown.as_ref() != Some(&now) {
                let (shown_in, next, before) = (app.clone(), now.clone(), shown);
                // It fails only once the event loop has ended, and the menu bar item with it.
                let drawn = app.run_on_main_thread(move || {
                    tray::show(&shown_in, &next, before.as_ref());
                });
                if drawn.is_err() {
                    return;
                }
                shown = Some(now);
            }
            let next = pin!(standings.changed());
            let again = pin!(looks_again.notified());
            if let Either::Left((Err(_), _)) = select(next, again).await {
                return;
            }
        }
    });
}
