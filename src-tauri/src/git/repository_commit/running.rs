//! The commit that runs in a repository now, so that another press can stop it.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard, PoisonError};

/// By the top of the worktree, whether the person pressed Stop.
static RUNNING: LazyLock<Mutex<HashMap<PathBuf, Arc<AtomicBool>>>> = LazyLock::new(Mutex::default);

fn running() -> MutexGuard<'static, HashMap<PathBuf, Arc<AtomicBool>>> {
    RUNNING.lock().unwrap_or_else(PoisonError::into_inner)
}

/// One commit, from its first check until the index is tidy.
pub(super) struct Running {
    repo_root: PathBuf,
    stop: Arc<AtomicBool>,
}

impl Running {
    /// `None` while another commit of Atlas runs there.
    pub(super) fn start(repo_root: &Path) -> Option<Self> {
        let mut running = running();
        if running.contains_key(repo_root) {
            return None;
        }
        let stop = Arc::new(AtomicBool::new(false));
        running.insert(repo_root.to_path_buf(), Arc::clone(&stop));
        Some(Self {
            repo_root: repo_root.to_path_buf(),
            stop,
        })
    }

    pub(super) fn is_stopped(&self) -> bool {
        self.stop.load(Ordering::Relaxed)
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        running().remove(&self.repo_root);
    }
}

/// Asks the commit that runs there to stop, and says whether one did.
pub(super) fn stop(repo_root: &Path) -> bool {
    let running = running();
    let commit = running.get(repo_root);
    commit.is_some_and(|stop| {
        stop.store(true, Ordering::Relaxed);
        true
    })
}
