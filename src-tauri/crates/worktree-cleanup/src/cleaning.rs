#[cfg(not(windows))]
use act_door::Turns;
#[cfg(not(windows))]
use agents_at_work::running::{HoldsFiles, NeedsOfRunning, TaskFolders};
#[cfg(not(windows))]
use tauri::Manager;
use tauri::{AppHandle, Runtime};

#[cfg(not(windows))]
use crate::cleanup::removed::{LastRemoval, last_removal_of};
#[cfg(not(windows))]
use crate::cleanup::stops::{Stops, stops_of};

/// What a removal and its put back work on.
#[derive(Clone)]
pub struct Cleaning {
    #[cfg(not(windows))]
    pub(crate) last_removal: LastRemoval,
    #[cfg(not(windows))]
    pub(crate) stops: Stops,
    /// For the fetch of the offer, which the door gives no turn.
    #[cfg(not(windows))]
    pub(crate) turns: Turns,
    #[cfg(not(windows))]
    pub(crate) task_folders: TaskFolders,
    #[cfg(not(windows))]
    pub(crate) holds_files: HoldsFiles,
}

impl Cleaning {
    #[cfg(not(windows))]
    pub fn of<R: Runtime>(app: &AppHandle<R>) -> Self {
        Self {
            last_removal: last_removal_of(app),
            stops: stops_of(app),
            turns: app.state::<NeedsOfRunning>().turns_of_an_offer.clone(),
            task_folders: app.state::<NeedsOfRunning>().task_folders.clone(),
            holds_files: app.state::<NeedsOfRunning>().holds_files,
        }
    }

    #[cfg(windows)]
    pub fn of<R: Runtime>(_: &AppHandle<R>) -> Self {
        Self {}
    }
}
