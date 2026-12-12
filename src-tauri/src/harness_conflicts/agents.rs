//! Which agent program works in which worktree, from Workshop's own snapshot, so the machine's
//! processes are listed and credited in one place.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, PoisonError};
use std::time::{Duration, Instant};

use serde_json::Value;
use tauri::{AppHandle, Manager};
use worktree_conflicts::Agent;

use crate::acp::session::AcpSessions;
use crate::work_status::{work_status_fingerprint, work_status_read};

/// The agents last seen at work. Workshop's snapshot runs Git without a time limit, so it is taken
/// on a thread of its own, one at a time, and a reader waits for it only so long.
#[derive(Clone, Default)]
pub(super) struct AgentsAtWork(Arc<(Mutex<Known>, Condvar)>);

#[derive(Default)]
struct Known {
    root: PathBuf,
    seen: Seen,
    is_asking: bool,
}

/// A snapshot's agents and the fingerprint Workshop gave with it: while that stands, no snapshot is
/// taken, and asking for it starts no process.
#[derive(Clone, Default)]
pub(super) struct Seen {
    pub(super) fingerprint: Option<String>,
    pub(super) agents: Vec<Agent>,
}

impl AgentsAtWork {
    /// The agents in the repository at `root`, or the last ones known there when `ask` has not
    /// answered within `wait`. `ask` gets what was seen last and may hand it back.
    pub(super) fn list(
        &self,
        root: &Path,
        wait: Duration,
        ask: impl FnOnce(Seen) -> Seen + Send + 'static,
    ) -> Vec<Agent> {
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
                _ if now.root == root => return now.seen.agents.clone(),
                _ => return vec![],
            }
        }
    }
}

/// Says the snapshot ended, also when its thread panicked.
struct Asking(AgentsAtWork);

impl Asking {
    fn lock(&self) -> std::sync::MutexGuard<'_, Known> {
        self.0 .0 .0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Drop for Asking {
    fn drop(&mut self) {
        self.lock().is_asking = false;
        self.0 .0 .1.notify_all();
    }
}

/// Workshop's snapshot of the repository at `root`, or `last` while its fingerprint stands.
pub(super) fn from_workshop(app: &AppHandle, root: &Path, last: Seen) -> Seen {
    let root = root.to_string_lossy().into_owned();
    let sessions = app.state::<AcpSessions>();
    let fingerprint = work_status_fingerprint(sessions.clone(), root.clone());
    if fingerprint.is_some() && fingerprint == last.fingerprint {
        return last;
    }
    let snapshot = serde_json::to_value(work_status_read(sessions, root));
    Seen {
        fingerprint,
        agents: snapshot.as_ref().map(agents_in).unwrap_or_default(),
    }
}

/// The first agent of each worktree row.
pub(super) fn agents_in(snapshot: &Value) -> Vec<Agent> {
    let rows = snapshot["worktrees"].as_array().into_iter().flatten();
    rows.filter_map(|row| {
        Some(Agent {
            worktree: row["path"].as_str()?.to_string(),
            tool: row.pointer("/agentProcesses/0/tool")?.as_str()?.to_string(),
        })
    })
    .collect()
}
