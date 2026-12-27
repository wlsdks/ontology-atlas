//! Who a process runs for, as the page may be told: a session it sent, nobody Atlas knows, or
//! someone it did not send and is told nothing about.

use std::collections::{HashMap, HashSet};

use machine_facts::{AgentTool, ProcessFacts, self_and_ancestors};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum Holder {
    /// A session the page sent, by its pid.
    Session(u32),
    /// No agent program is above it.
    Outside,
    /// An agent program the page did not send.
    Unsent,
}

/// The nearest agent program holds it; one the page did not send counts as the sent one above it only when both are the same tool, as the
/// worktree read credits them. O(ancestor chain).
pub(crate) fn holder_of(
    process: &ProcessFacts,
    by_pid: &HashMap<u32, &ProcessFacts>,
    sent: &HashSet<u32>,
) -> Holder {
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

/// The nearest agent program at or above `process`. O(ancestor chain).
pub(super) fn agent_of(
    process: &ProcessFacts,
    by_pid: &HashMap<u32, &ProcessFacts>,
) -> Option<u32> {
    self_and_ancestors(process, by_pid)
        .find(|above| above.tool.is_some())
        .map(|agent| agent.pid)
}
