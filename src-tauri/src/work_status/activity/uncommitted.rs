//! The uncommitted files of each worktree as its last activity read found them: the whole list,
//! for the field's lights. They stay in Rust, and only while the page keeps asking for activity.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::{Arc, LazyLock, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use super::READING;
use crate::work_status::lease::Lease;

const HELD_AFTER_LAST_ASK: Duration = Duration::from_secs(10);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Change {
    /// Git does not track it yet.
    Untracked,
    /// Tracked, in no commit yet.
    Added,
    Edited,
    /// Gone from the index or the disk.
    Removed,
}

#[derive(Clone, PartialEq, Eq)]
pub(in crate::work_status) struct UncommittedFile {
    /// Relative to the worktree, in Git's `/` spelling; a new folder that is a repository of its own ends in `/`.
    pub(in crate::work_status) path: String,
    pub(in crate::work_status) change: Change,
    /// `None` when it was removed or no longer stats.
    pub(in crate::work_status) changed_at_ms: Option<i64>,
}

/// Leaves out the name, so no log line, error or panic message can carry it.
impl std::fmt::Debug for UncommittedFile {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("UncommittedFile")
            .field("change", &self.change)
            .field("changed_at_ms", &self.changed_at_ms)
            .finish_non_exhaustive()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(in crate::work_status) enum Uncommitted {
    /// Last changed first.
    Files(Vec<UncommittedFile>),
    TooMany,
}

impl Uncommitted {
    /// The files read of the `counted` ones Git printed.
    pub(super) fn of(files: Vec<UncommittedFile>, counted: usize) -> Self {
        if files.len() == counted {
            Self::Files(files)
        } else {
            Self::TooMany
        }
    }
}

/// By worktree id, those of one repository whose last read answered.
#[derive(Clone, Default)]
pub(in crate::work_status) struct UncommittedLists {
    root: PathBuf,
    pub(in crate::work_status) by_worktree: BTreeMap<String, Arc<Uncommitted>>,
}

static HELD: LazyLock<Mutex<Arc<UncommittedLists>>> = LazyLock::new(Mutex::default);
static LEASE: Lease = Lease::new(HELD_AFTER_LAST_ASK, forget_unless_reading);

/// A read under way is an ask too, and renews the lease as it ends.
pub(super) fn forget_unless_reading() {
    if !READING.load(Ordering::Acquire) {
        *held_lists() = Arc::default();
    }
}

fn held_lists() -> MutexGuard<'static, Arc<UncommittedLists>> {
    HELD.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The page still asks: what is held stays another `HELD_AFTER_LAST_ASK`.
pub(super) fn keep() {
    LEASE.renew();
}

/// The lists held for `root`, the same `Arc` until a read finds other files.
pub(in crate::work_status) fn current(root: &Path) -> Arc<UncommittedLists> {
    let lists = Arc::clone(&held_lists());
    if lists.root == root {
        lists
    } else {
        Arc::default()
    }
}

/// `None` when Git did not answer: the list before it no longer holds.
pub(super) fn hold(root: &Path, id: &str, list: Option<Uncommitted>) {
    let mut held = held_lists();
    if held.root == root && held.by_worktree.get(id).map(AsRef::as_ref) == list.as_ref() {
        return;
    }
    let mut lists = if held.root == root {
        UncommittedLists::clone(&held)
    } else {
        UncommittedLists {
            root: root.to_path_buf(),
            ..UncommittedLists::default()
        }
    };
    match list {
        Some(list) => lists.by_worktree.insert(id.to_string(), Arc::new(list)),
        None => lists.by_worktree.remove(id),
    };
    *held = Arc::new(lists);
}
