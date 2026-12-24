//! The one door every change of the app passes: where its log is, and what a quit does with a change
//! that is under way.

use std::time::{Duration, Instant};

use act_door::{Door, Drained};
use tauri::{AppHandle, Manager, Runtime};

use crate::blocking;

#[cfg(test)]
mod tests;

pub(crate) fn of<R: Runtime>(app: &AppHandle<R>) -> Door {
    match app.path().app_data_dir() {
        Ok(folder) => Door::with_log_in(folder),
        Err(error) => {
            log::warn!("no folder for the act log, so every act is refused: {error}");
            Door::default()
        }
    }
}

/// What still ran when a quit stopped waiting.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct CutShort {
    /// The one in hand is left with its line and no ending, by which a later start finds it.
    acts: Drained,
    /// Saves of files and keychain work.
    operations: usize,
}

impl CutShort {
    pub(crate) const NOTHING: Self = Self {
        acts: Drained::All,
        operations: 0,
    };

    pub(crate) fn log(&self) {
        if self.acts == Drained::SomeStillRun {
            log::warn!("exit cut an act short; its line in the act log has no ending");
        }
        if self.operations > 0 {
            let count = self.operations;
            log::warn!("exit cut {count} file or keychain operation(s) short");
        }
    }
}

/// Lets nothing new begin, neither an act nor a save, then waits for both until one moment: an act
/// that takes long never takes the time of a note that is being saved.
pub(crate) fn finish_work(door: &Door, limit: Duration) -> CutShort {
    door.close();
    blocking::close();
    let until = Instant::now() + limit;
    CutShort {
        acts: door.drain(until),
        operations: blocking::drain(until),
    }
}
