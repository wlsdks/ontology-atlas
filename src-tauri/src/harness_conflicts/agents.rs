//! Which agent program works in which worktree, on which branch and how far past the base branch,
//! from Workshop's own snapshot, so the machine's processes and worktrees are read in one place.

use std::convert::Infallible;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, PoisonError};
use std::time::{Duration, Instant};

use atlas_contract::{Budget, Fetch, Fetches, Halt, Late};
use serde_json::Value;
use tauri::AppHandle;
use worktree_conflicts::Agent;

use crate::work_status::operations::{
    WorkStatusFingerprint, WorkStatusFingerprintInput, WorkStatusRead, WorkStatusReadInput,
};
use crate::work_status::running::Running;

/// The agents last seen at work. Workshop's snapshot may take its whole deadline, so it is taken
/// on a thread of its own, one at a time, and a reader waits for it only so long.
#[derive(Clone, Default)]
pub(super) struct AgentsAtWork(Arc<(Mutex<Known>, Condvar)>);

#[derive(Default)]
struct Known {
    root: PathBuf,
    seen: Seen,
    is_asking: bool,
}

/// A snapshot's worktrees and the fingerprint Workshop gave with it: while that stands, no snapshot
/// is taken, and asking for it starts no process.
#[derive(Clone, Default)]
pub(super) struct Seen {
    pub(super) fingerprint: Option<String>,
    pub(super) worktrees: Vec<WorktreeAtWork>,
}

impl Seen {
    /// A snapshot Git was late for a part of is taken again at the next ask.
    pub(super) fn of(fingerprint: Option<String>, snapshot: &Value) -> Self {
        Self {
            fingerprint: fingerprint.filter(|_| snapshot["whole"] == true),
            worktrees: worktrees_in(snapshot),
        }
    }
}

/// One worktree row of Workshop's snapshot, by the path Git lists it under.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct WorktreeAtWork {
    pub(super) path: String,
    pub(super) branch: Option<String>,
    /// Commits past the base branch, as Workshop counted them.
    pub(super) ahead: Option<u32>,
    /// The first agent program Workshop credits with this worktree.
    pub(super) tool: Option<String>,
}

/// The agent of each worktree that has one.
pub(super) fn agents_of(worktrees: &[WorktreeAtWork]) -> Vec<Agent> {
    let agents = worktrees.iter().filter_map(|worktree| {
        Some(Agent {
            worktree: worktree.path.clone(),
            tool: worktree.tool.clone()?,
        })
    });
    agents.collect()
}

impl AgentsAtWork {
    /// The worktrees of the repository at `root`, or the last ones known there when `ask` has not
    /// answered within `wait`. `ask` gets what was seen last and may hand it back.
    pub(super) fn list(
        &self,
        root: &Path,
        wait: Duration,
        ask: impl FnOnce(Seen) -> Seen + Send + 'static,
    ) -> Vec<WorktreeAtWork> {
        let until = Instant::now() + wait;
        let (known, changed) = &*self.0;
        let mut ask = Some(ask);
        let mut now = known.lock().unwrap_or_else(PoisonError::into_inner);
        loop {
            let left = until.saturating_duration_since(Instant::now());
            if now.is_asking && !left.is_zero() {
                let waited = changed.wait_timeout(now, left);
                now = waited.unwrap_or_else(PoisonError::into_inner).0;
                continue;
            }
            match ask.take() {
                Some(ask) if !now.is_asking => {
                    if now.root != root {
                        (now.root, now.seen) = (root.to_path_buf(), Seen::default());
                    }
                    now.is_asking = true;
                    let (last, asking) = (now.seen.clone(), Asking(self.clone()));
                    std::thread::spawn(move || {
                        let seen = ask(last);
                        asking.lock().seen = seen;
                    });
                }
                _ if now.root == root => return now.seen.worktrees.clone(),
                _ => return vec![],
            }
        }
    }
}

/// Says the snapshot ended, also when its thread panicked.
struct Asking(AgentsAtWork);

impl Asking {
    fn lock(&self) -> std::sync::MutexGuard<'_, Known> {
        self.0.0.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Drop for Asking {
    fn drop(&mut self) {
        self.lock().is_asking = false;
        self.0.0.1.notify_all();
    }
}

/// Workshop's snapshot of the repository at `root`, or `last` while its fingerprint stands and when
/// a read ends late.
pub(super) fn from_workshop(app: &AppHandle, root: &Path, last: Seen) -> Seen {
    seen_now(&Running::of(app), root, last.fingerprint.as_deref())
        .ok()
        .flatten()
        .unwrap_or(last)
}

/// `None` while the fingerprint is still `known`.
fn seen_now(running: &Running, root: &Path, known: Option<&str>) -> Result<Option<Seen>, Late> {
    let root = root.to_string_lossy().into_owned();
    let input = WorkStatusFingerprintInput {
        repository_path: root.clone().into(),
    };
    let fingerprint = in_time::<WorkStatusFingerprint>(running, input)?;
    if fingerprint.is_some() && fingerprint.as_deref() == known {
        return Ok(None);
    }
    let input = WorkStatusReadInput {
        repository_path: root.into(),
    };
    let snapshot = serde_json::to_value(in_time::<WorkStatusRead>(running, input)?);
    Ok(Some(Seen::of(fingerprint, &snapshot.unwrap_or_default())))
}

fn in_time<F: Fetch<Failure = Infallible>>(
    running: &impl Fetches<F>,
    input: F::Input,
) -> Result<F::Output, Late> {
    let budget = Budget::of(F::DEADLINE);
    running.fetch(input, &budget).map_err(|Halt::Late| Late)
}

/// Each worktree row with a path, and the first agent Workshop credits with it.
pub(super) fn worktrees_in(snapshot: &Value) -> Vec<WorktreeAtWork> {
    let rows = snapshot["worktrees"].as_array().into_iter().flatten();
    rows.filter_map(|row| {
        let text = |pointer: &str| row.pointer(pointer)?.as_str().map(str::to_string);
        Some(WorktreeAtWork {
            path: text("/path")?,
            branch: text("/branch"),
            ahead: row["ahead"]
                .as_u64()
                .and_then(|ahead| u32::try_from(ahead).ok()),
            tool: text("/agentProcesses/0/tool"),
        })
    })
    .collect()
}
