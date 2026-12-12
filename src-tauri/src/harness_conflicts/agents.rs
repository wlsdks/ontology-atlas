//! Which agent program works in which worktree, from Workshop's own snapshot, so the machine's
//! processes are listed and credited in one place.

use std::path::Path;

use serde_json::Value;
use tauri::State;
use worktree_conflicts::Agent;

use crate::acp::session::AcpSessions;
use crate::work_status::{work_status_fingerprint, work_status_read};

/// The agents at work, read again only when Workshop's fingerprint moves: it holds which agent
/// works in which worktree and spawns no process.
#[derive(Default)]
pub(super) struct AgentsAtWork {
    fingerprint: Option<String>,
    agents: Vec<Agent>,
}

impl AgentsAtWork {
    pub(super) fn refresh(&mut self, sessions: State<'_, AcpSessions>, root: &Path) {
        let root = root.to_string_lossy().into_owned();
        let fingerprint = work_status_fingerprint(sessions.clone(), root.clone());
        if fingerprint.is_some() && fingerprint == self.fingerprint {
            return;
        }
        let snapshot = serde_json::to_value(work_status_read(sessions, root));
        self.agents = snapshot.as_ref().map(agents_in).unwrap_or_default();
        self.fingerprint = fingerprint;
    }

    pub(super) fn list(&self) -> &[Agent] {
        &self.agents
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
