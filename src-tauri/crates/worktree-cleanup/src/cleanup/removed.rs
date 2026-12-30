//! What the last press of the removal took away, kept in memory for Put back.

use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use act_door::OfferId;
use agents_at_work::running::HeldAt;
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
    /// The branch's own settings.
    pub(crate) settings: Vec<(String, String)>,
    /// Git kept it or Put back made it, so whatever it points at now is no other branch of the
    /// same name.
    pub(crate) is_branch_there: bool,
    /// Its ignored files that no other checkout had.
    pub(crate) files: Option<HeldAt>,
}

/// The app's one record; a clone is the same one.
#[derive(Clone, Default)]
pub(crate) struct LastRemoval(Arc<Mutex<Vec<Removed>>>);

impl LastRemoval {
    fn lock(&self) -> MutexGuard<'_, Vec<Removed>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Kept before the first step of its removal, so one that is cut short can be put back too.
    pub(crate) fn keep(&self, removed: Removed) {
        let mut kept = self.lock();
        let is_it = |one: &&mut Removed| one.press == removed.press && one.key == removed.key;
        match kept.iter_mut().find(is_it) {
            Some(one) => *one = removed,
            None => kept.push(removed),
        }
    }

    /// The branch of this one stands, by Git's refusal or by Put back.
    pub(crate) fn branch_is_there(&self, press: OfferId, key: &str) {
        let mut kept = self.lock();
        for one in kept
            .iter_mut()
            .filter(|one| one.press == press && one.key == key)
        {
            one.is_branch_there = true;
        }
    }

    /// Once `press` removed something, what an earlier one removed is let go.
    pub(crate) fn let_go_before(&self, press: OfferId) {
        self.lock().retain(|one| one.press == press);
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
