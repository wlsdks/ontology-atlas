//! The days of a year that is still read, told as its history comes in.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use atlas_contract::wire;

use super::WorkDay;

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct DaysSoFar {
    /// Today when the read began, and the last of the days looked at.
    pub(super) last_date: String,
    /// The days known to have a commit or a session, oldest first. A day only gains by what is
    /// still read.
    pub(super) days: Vec<WorkDay>,
    /// Every day is known; what the commits changed is still read.
    pub(super) are_all_known: bool,
}

/// By the open folder, what its read has met.
#[derive(Default)]
pub(crate) struct YearsUnderWay(Mutex<HashMap<PathBuf, DaysSoFar>>);

impl YearsUnderWay {
    pub(crate) fn of(&self, vault: &Path) -> Option<DaysSoFar> {
        self.held().get(vault).cloned()
    }

    pub(crate) fn begin<'a>(&'a self, vault: &'a Path) -> YearUnderWay<'a> {
        YearUnderWay { years: self, vault }
    }

    fn held(&self) -> MutexGuard<'_, HashMap<PathBuf, DaysSoFar>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// One read; what it told goes with it, however it ends.
pub(crate) struct YearUnderWay<'a> {
    years: &'a YearsUnderWay,
    vault: &'a Path,
}

impl YearUnderWay<'_> {
    pub(crate) fn tell(&self, days: DaysSoFar) {
        self.years.held().insert(self.vault.to_path_buf(), days);
    }
}

impl Drop for YearUnderWay<'_> {
    fn drop(&mut self) {
        self.years.held().remove(self.vault);
    }
}
