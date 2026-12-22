//! What Git said of each head, kept from one read to the next. A commit never changes, so only a
//! head that moved, or every head once the base moved, is asked about again.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use super::WorktreeRow;

static LAST_READ: Mutex<Option<Arc<KnownHeads>>> = Mutex::new(None);

#[derive(Clone)]
pub(super) struct LastCommit {
    pub(super) at: i64,
    pub(super) author: Option<String>,
}

#[derive(Default)]
pub(super) struct KnownHeads {
    base_head: Option<String>,
    ahead: HashMap<String, u32>,
    last_commits: HashMap<String, LastCommit>,
}

impl KnownHeads {
    pub(super) fn ahead(&self, base_head: &str, head: &str) -> Option<u32> {
        if self.base_head.as_deref() != Some(base_head) {
            return None;
        }
        self.ahead.get(head).copied()
    }

    pub(super) fn last_commit(&self, head: &str) -> Option<LastCommit> {
        self.last_commits.get(head).cloned()
    }

    /// The heads of `rows` alone, so the memory never outgrows one listing. What Git did not answer
    /// is left out and asked again; `counted` says whether a row's `ahead` came from Git.
    pub(super) fn of(
        rows: &[WorktreeRow],
        base_head: Option<&str>,
        counted: impl Fn(&WorktreeRow) -> bool,
    ) -> Self {
        let mut known = Self {
            base_head: base_head.map(str::to_string),
            ..Self::default()
        };
        for row in rows {
            let Some(head) = &row.head else { continue };
            if let Some(ahead) = row.ahead.filter(|_| counted(row)) {
                known.ahead.insert(head.clone(), ahead);
            }
            if let Some(at) = row.last_commit_at {
                let author = row.last_commit_author.clone();
                known
                    .last_commits
                    .insert(head.clone(), LastCommit { at, author });
            }
        }
        known
    }
}

pub(super) fn from_last_read() -> Arc<KnownHeads> {
    LAST_READ
        .lock()
        .ok()
        .and_then(|held| held.clone())
        .unwrap_or_default()
}

pub(super) fn keep(known: KnownHeads) {
    if let Ok(mut held) = LAST_READ.lock() {
        *held = Some(Arc::new(known));
    }
}
