//! The agents that work outside this repository, by their folder, with all that runs under them.

#[cfg(test)]
mod tests;

use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};
use std::path::Path;

use serde::Serialize;

use super::attribute::{Measured, SessionLoad, by_session};
use super::folders::FolderNames;
use super::holder::{Holder, agent_of};
use super::{Observed, round_cores};
use agents_at_work::agent_tool::AgentTool as AgentToolName;
use agents_at_work::plain_text::PlainText;
use machine_facts::{AgentTool, ProcessFacts};

const MAX_AGENTS_ELSEWHERE: usize = 20;

/// The agents of one tool in one folder.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct AgentElsewhere {
    pub(crate) tool: AgentToolName,
    /// The name of the folder it works in, after that of a folder above it when two would read
    /// alike; empty when the folder has no name to show.
    pub(crate) folder: Vec<PlainText>,
    pub(crate) load: SessionLoad,
}

/// A process a session the page sent already holds is in that session's figure alone.
/// O(processes × (ancestor chain + worktrees)).
pub(super) fn agents_elsewhere(
    observed: &[Observed<'_>],
    by_pid: &HashMap<u32, &ProcessFacts>,
    acp_pids: &[u32],
    names: &FolderNames<'_>,
    credited_to_sessions: &HashSet<u32>,
) -> Vec<AgentElsewhere> {
    let mut first_of: HashMap<(AgentTool, &Path), u32> = HashMap::new();
    let measured: Vec<Measured> = observed
        .iter()
        .filter(|process| {
            process.holder == Holder::Unsent && !credited_to_sessions.contains(&process.fact.pid)
        })
        .filter_map(|process| {
            let agent = *by_pid.get(&agent_of(process.fact, by_pid, acp_pids)?)?;
            let folder = agent.folder.as_deref()?;
            let tool = agent.tool.filter(|_| names.is_outside(folder))?;
            let first = *first_of.entry((tool, folder)).or_insert(agent.pid);
            process.measured_for(first)
        })
        .collect();
    let mut loads = by_session(&measured);
    let mut agents: Vec<(&Path, AgentElsewhere)> = first_of
        .into_iter()
        .filter_map(|((tool, folder), first)| {
            let mut load = loads.remove(&first)?;
            round_cores(&mut load);
            Some((
                folder,
                AgentElsewhere {
                    tool: tool.into(),
                    folder: names.names(folder),
                    load,
                },
            ))
        })
        .collect();
    agents.sort_by_key(|(folder, agent)| (Reverse(agent.load.memory_bytes), *folder));
    agents.truncate(MAX_AGENTS_ELSEWHERE);
    let folders: Vec<(&Path, Vec<PlainText>)> = agents
        .iter()
        .map(|(folder, agent)| (*folder, agent.folder.clone()))
        .collect();
    agents
        .into_iter()
        .map(|(folder, mut agent)| {
            let alike: Vec<&Path> = folders
                .iter()
                .filter(|(other, names)| *other != folder && *names == agent.folder)
                .map(|(other, _)| *other)
                .collect();
            if !alike.is_empty()
                && let Some(apart) = names.names_apart(folder, &alike)
            {
                agent.folder = apart;
            }
            agent
        })
        .collect()
}
