//! The last listing of a repository, used again while Git's records of it stand still. An agent
//! program that starts or ends asks for the rows again, and that alone runs no Git.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use super::RepositoryRead;
use crate::work_status::fingerprint::{modified, repository_stamp};

/// The stamp misses a branch moved from outside its worktree and a change in the person's own Git
/// settings; both show once this has passed.
const KEPT_FOR: Duration = Duration::from_secs(60);

static LAST_LISTING: Mutex<Option<Arc<Listing>>> = Mutex::new(None);

/// One full read of a repository's worktrees, before any session or program is placed in them.
pub(super) struct Listing {
    pub(super) chosen: PathBuf,
    pub(super) common_dir: PathBuf,
    /// Taken before Git listed the worktrees, so a change during the read shows as a moved stamp.
    pub(super) stamp: String,
    /// The `.git` of each folder Git listed and when it was written: one that moved may name
    /// another repository.
    pub(super) pointers: Vec<(PathBuf, Option<SystemTime>)>,
    pub(super) read_at: Instant,
    /// No part was late; a listing with an unknown part is asked for again.
    pub(super) is_whole: bool,
    pub(super) read: RepositoryRead,
}

impl Listing {
    pub(super) fn holds(&self, chosen: &Path, now: Instant) -> bool {
        self.chosen == chosen
            && now.duration_since(self.read_at) < KEPT_FOR
            && self.stamp == repository_stamp(&self.common_dir)
            && self
                .pointers
                .iter()
                .all(|(pointer, written)| modified(pointer) == *written)
    }
}

pub(super) fn that_holds(chosen: &Path) -> Option<Arc<Listing>> {
    let last = LAST_LISTING.lock().ok()?.clone()?;
    last.holds(chosen, Instant::now()).then_some(last)
}

pub(super) fn keep(listing: Arc<Listing>) {
    if let Ok(mut held) = LAST_LISTING.lock() {
        *held = Some(listing);
    }
}
