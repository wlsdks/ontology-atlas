//! Who a process runs for, as the page may be told: a session it sent, nobody Atlas knows, or
//! someone it did not send and is told nothing about.

use std::collections::{HashMap, HashSet};

use super::acp_session_of;
use crate::work_status::agent_processes::{AgentTool, ProcessFacts, self_and_ancestors};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum Holder {
    /// A session the page sent, by its pid.
    Session(u32),
    /// No agent program and no Atlas conversation is above it.
    Outside,
    /// An agent program or an Atlas conversation the page did not send.
    Unsent,
}

/// An Atlas conversation holds its whole tree. Otherwise the nearest agent program does; one the
/// page did not send counts as the sent one above it only when both are the same tool, as the
/// worktree read credits them. O(ancestor chain).
pub(crate) fn holder_of(
    process: &ProcessFacts,
    by_pid: &HashMap<u32, &ProcessFacts>,
    acp_pids: &[u32],
    sent: &HashSet<u32>,
) -> Holder {
    if let Some(acp) = acp_session_of(process, by_pid, acp_pids) {
        return if sent.contains(&acp) {
            Holder::Session(acp)
        } else {
            Holder::Unsent
        };
    }
    let mut nearest: Option<AgentTool> = None;
    for agent in self_and_ancestors(process, by_pid) {
        let Some(tool) = agent.tool else { continue };
        if *nearest.get_or_insert(tool) != tool {
            return Holder::Unsent;
        }
        if sent.contains(&agent.pid) {
            return Holder::Session(agent.pid);
        }
    }
    if nearest.is_some() {
        Holder::Unsent
    } else {
        Holder::Outside
    }
}

/// The agent `process` runs for, as `holder_of` finds it: the Atlas conversation it lies in, else
/// the nearest agent program at or above it. O(ancestor chain).
pub(super) fn agent_of(
    process: &ProcessFacts,
    by_pid: &HashMap<u32, &ProcessFacts>,
    acp_pids: &[u32],
) -> Option<u32> {
    acp_session_of(process, by_pid, acp_pids).or_else(|| {
        self_and_ancestors(process, by_pid)
            .find(|above| above.tool.is_some())
            .map(|agent| agent.pid)
    })
}
