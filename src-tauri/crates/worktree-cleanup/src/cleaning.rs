#[cfg(not(windows))]
use act_door::Turns;
#[cfg(not(windows))]
use agents_at_work::running::NeedsOfRunning;
use agents_at_work::running::Running;
#[cfg(not(windows))]
use tauri::Manager;
use tauri::{AppHandle, Runtime};

#[cfg(not(windows))]
use crate::cleanup::removed::{LastRemoval, last_removal_of};

/// What a removal and its put back work on.
#[derive(Clone)]
pub struct Cleaning {
    #[cfg(not(windows))]
    pub(crate) running: Running,
    #[cfg(not(windows))]
    pub(crate) last_removal: LastRemoval,
    /// For the fetch of the offer, which the door gives no turn.
    #[cfg(not(windows))]
    pub(crate) turns: Turns,
}

impl Cleaning {
    #[cfg(not(windows))]
    pub fn of<R: Runtime>(app: &AppHandle<R>, running: Running) -> Self {
        Self {
            running,
            last_removal: last_removal_of(app),
            turns: app.state::<NeedsOfRunning>().turns_of_an_offer.clone(),
        }
    }

    #[cfg(windows)]
    pub fn of<R: Runtime>(_: &AppHandle<R>, _: Running) -> Self {
        Self {}
    }
}
