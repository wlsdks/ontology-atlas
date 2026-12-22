//! One run at a time writes and commits the documents of a folder, whoever asks: the page, the
//! scheduled check, or the recovery of a run Atlas quit in.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};

/// The run journals whose folder has a run going.
static RUNNING: Mutex<BTreeSet<PathBuf>> = Mutex::new(BTreeSet::new());
static ENDED: Condvar = Condvar::new();

/// The right to write a folder's documents; dropping it lets the next run go on.
pub(super) struct Turn(PathBuf);

impl Turn {
    /// Waits for the run that is going, which its commit's deadline ends.
    pub(super) fn wait(journal: &Path) -> Self {
        let running = ENDED.wait_while(running(), |running| running.contains(journal));
        running
            .unwrap_or_else(PoisonError::into_inner)
            .insert(journal.to_path_buf());
        Self(journal.to_path_buf())
    }

    /// `None` while a run is going.
    pub(super) fn try_now(journal: &Path) -> Option<Self> {
        let is_free = running().insert(journal.to_path_buf());
        is_free.then(|| Self(journal.to_path_buf()))
    }
}

impl Drop for Turn {
    fn drop(&mut self) {
        running().remove(&self.0);
        ENDED.notify_all();
    }
}

/// A run that panicked left no half-made entry, so its poison says nothing.
fn running() -> MutexGuard<'static, BTreeSet<PathBuf>> {
    RUNNING.lock().unwrap_or_else(PoisonError::into_inner)
}
