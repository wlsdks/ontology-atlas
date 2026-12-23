//! One act at a time in a repository, and none that waits for another repository's.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};

static ACTING: Mutex<BTreeSet<PathBuf>> = Mutex::new(BTreeSet::new());
static ENDED: Condvar = Condvar::new();

fn acting() -> MutexGuard<'static, BTreeSet<PathBuf>> {
    ACTING.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Held by an act from its check to its end, so that a second press in the repository finds the
/// first one done. A commit's hooks can last for minutes, so a question or a list never waits for it.
pub(in super::super) struct OnlyAct {
    repo_root: PathBuf,
}

impl OnlyAct {
    /// Waits until no other act runs there.
    pub(in super::super) fn wait(repo_root: &Path) -> Self {
        let acting = acting();
        let mut acting = ENDED
            .wait_while(acting, |acting| acting.contains(repo_root))
            .unwrap_or_else(PoisonError::into_inner);
        Self::begin(&mut acting, repo_root)
    }

    /// `None` while another runs there.
    pub(in super::super) fn now(repo_root: &Path) -> Option<Self> {
        let mut acting = acting();
        (!acting.contains(repo_root)).then(|| Self::begin(&mut acting, repo_root))
    }

    fn begin(acting: &mut BTreeSet<PathBuf>, repo_root: &Path) -> Self {
        acting.insert(repo_root.to_path_buf());
        Self {
            repo_root: repo_root.to_path_buf(),
        }
    }
}

impl Drop for OnlyAct {
    fn drop(&mut self) {
        acting().remove(&self.repo_root);
        ENDED.notify_all();
    }
}
