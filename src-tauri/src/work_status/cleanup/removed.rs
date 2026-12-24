//! What the last press of the removal took away, kept in memory for Put back.

use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use act_door::OfferId;
use tauri::{AppHandle, Manager, Runtime};

use super::plan::WorktreeTarget;

#[derive(Debug, Clone)]
pub(crate) struct Removed {
    /// The offer whose press removed it.
    pub(crate) press: OfferId,
    pub(crate) root: PathBuf,
    pub(crate) key: String,
    pub(crate) branch: Option<String>,
    pub(crate) sha: String,
    pub(crate) worktree: Option<WorktreeTarget>,
    /// `branch.<name>.remote` and `.merge`.
    pub(crate) upstream: Option<(String, String)>,
    /// Git kept it, so whatever it points at now is no other branch of the same name.
    pub(crate) is_branch_kept: bool,
}

/// The app's one record; a clone is the same one.
#[derive(Clone, Default)]
pub(crate) struct LastRemoval(Arc<Mutex<Vec<Removed>>>);

impl LastRemoval {
    fn lock(&self) -> MutexGuard<'_, Vec<Removed>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Kept before the first step of its removal, so one that is cut short can be put back too.
    /// What an earlier press removed is let go.
    pub(crate) fn keep(&self, removed: Removed) {
        let mut kept = self.lock();
        kept.retain(|one| one.press == removed.press && one.key != removed.key);
        kept.push(removed);
    }

    pub(crate) fn forget(&self, press: OfferId, key: &str) {
        self.lock()
            .retain(|one| one.press != press || one.key != key);
    }

    /// What `press` removed, the last first.
    pub(crate) fn of(&self, press: OfferId) -> Vec<Removed> {
        let kept = self.lock();
        let of_it = kept.iter().rev().filter(|one| one.press == press);
        of_it.cloned().collect()
    }
}

pub(crate) fn last_removal_of<R: Runtime>(app: &AppHandle<R>) -> LastRemoval {
    if app.try_state::<LastRemoval>().is_none() {
        app.manage(LastRemoval::default());
    }
    app.state::<LastRemoval>().inner().clone()
}
