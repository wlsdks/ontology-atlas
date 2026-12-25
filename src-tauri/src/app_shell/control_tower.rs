//! Keeps the control tower's answer true while Atlas runs, and hands each new one to the menu bar.
//! `tower-watch` decides when to look; here it gets what it reads.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Instant, SystemTime};

use atlas_contract::Moment;
use control_tower::Answer;
use tauri::{AppHandle, Manager};
use tower_watch::{Surroundings, ToldHome, TowerWatch};

/// What the root hands over, so that this module names none of the others.
pub(crate) struct Sources {
    /// The settings folders of Claude Code whose sessions count.
    pub(crate) settings: fn() -> Vec<PathBuf>,
    /// Asks for their lists, run in this working folder; `None` while the person has that off.
    pub(crate) lists: fn(&Path) -> Option<Vec<ToldHome>>,
    /// The folders the person chose.
    pub(crate) chosen: fn() -> Vec<PathBuf>,
    /// The worktrees of the repository a folder is the top of.
    pub(crate) worktrees_of: fn(&Path) -> Vec<PathBuf>,
    /// Has something called after the person switched the read of the lists on or off.
    pub(crate) when_switched: fn(Box<dyn Fn() + Send + Sync>),
    pub(crate) data_folder: PathBuf,
}

impl Surroundings for Sources {
    fn settings(&self) -> Vec<PathBuf> {
        (self.settings)()
    }

    fn lists(&self) -> Option<Vec<ToldHome>> {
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

/// Watches until Atlas ends, and has `show` called on the main thread with the answer now and with
/// each one that differs.
pub(crate) fn watch_from_now_on(
    app: &AppHandle,
    sources: Sources,
    show: impl Fn(&AppHandle, &Answer) + Send + Sync + 'static,
) {
    let when_switched = sources.when_switched;
    let runtime = tauri::async_runtime::handle();
    let settings = sources.settings();
    let watch = Arc::new(TowerWatch::start(runtime.inner(), &settings, sources));
    let switched = Arc::clone(&watch);
    when_switched(Box::new(move || switched.look_again(Instant::now())));
    let mut answers = watch.answers();
    app.manage(watch);
    let (app, show) = (app.clone(), Arc::new(show));
    tauri::async_runtime::spawn(async move {
        loop {
            let answer = answers.borrow_and_update().clone();
            let (shown_in, show) = (app.clone(), Arc::clone(&show));
            // It fails only once the event loop has ended, and the menu bar item with it.
            let is_over = app
                .run_on_main_thread(move || show(&shown_in, &answer))
                .is_err();
            if is_over || answers.changed().await.is_err() {
                return;
            }
        }
    });
}
