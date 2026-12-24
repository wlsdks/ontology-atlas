//! Who worked where, as whole listings of the programs tell it. Nobody goes missing: an agent that
//! no longer works in a folder has left it, and is told so with whether its program ended.

use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::time::{Duration, Instant};

use serde::Serialize;

use super::agent_processes::AgentProcess;

#[cfg(test)]
mod tests;

/// A command runs for seconds and the agent thinks between commands; this keeps the worktree
/// credited through that pause instead of flickering away.
const RECENT_GRACE: Duration = Duration::from_secs(90);
const MAX_LEFT: usize = 64;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(rename = "LeftAgentProgram"))]
#[serde(rename_all = "camelCase")]
pub(crate) enum Program {
    /// It runs, and has not worked here lately.
    Running,
    /// A whole listing made since does not hold it.
    Ended,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(crate) struct Left {
    pub(crate) agent: AgentProcess,
    /// When Atlas last saw it at work in this folder, which is not the moment it ended.
    pub(crate) last_here_ms: i64,
    pub(crate) program: Program,
}

/// The agents outside Atlas, by one whole listing and those before it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Agents {
    /// By pid, then folder.
    pub(crate) at_work: Vec<AgentProcess>,
    /// The last to leave first; none that is at work in another folder.
    pub(crate) left: Vec<Left>,
}

/// What one whole listing says.
pub(super) struct Seen {
    pub(super) at_work: Vec<AgentProcess>,
    /// The start of every process, where the listing has it.
    pub(super) starts: HashMap<u32, Option<i64>>,
    /// The agent programs that run under an Atlas conversation, which says what they do itself.
    pub(super) of_atlas: HashSet<u32>,
}

#[derive(Debug, Clone, Copy)]
pub(super) struct Moment {
    pub(super) at: Instant,
    pub(super) epoch_ms: i64,
}

#[derive(Debug)]
struct Entry {
    agent: AgentProcess,
    last_here: Moment,
    program: Program,
}

impl Entry {
    fn is(&self, agent: &AgentProcess) -> bool {
        self.is_program_of(agent) && self.agent.folder == agent.folder
    }

    fn is_program_of(&self, agent: &AgentProcess) -> bool {
        (self.agent.pid, self.agent.started_at) == (agent.pid, agent.started_at)
    }

    /// A pid and its start name one process for ever, so one listed again had not ended; a start
    /// that was not read says neither.
    fn program_in(&self, starts: &HashMap<u32, Option<i64>>) -> Program {
        match (starts.get(&self.agent.pid), self.agent.started_at) {
            (Some(Some(listed)), Some(started_at)) if *listed == started_at => Program::Running,
            (None, _) | (Some(Some(_)), Some(_)) => Program::Ended,
            (Some(None), _) | (_, None) => self.program,
        }
    }

    fn works_at(&self, now: Instant) -> bool {
        self.program == Program::Running
            && now.saturating_duration_since(self.last_here.at) < RECENT_GRACE
    }
}

#[derive(Debug, Default)]
pub(super) struct Roll {
    /// The last seen at work first.
    entries: Vec<Entry>,
    moved_at: Option<Instant>,
}

impl Roll {
    pub(super) const fn new() -> Self {
        Self {
            entries: Vec::new(),
            moved_at: None,
        }
    }

    /// Moves by one whole listing; `exists` says whether a folder is still there.
    /// O(entries × at work + entries log entries).
    pub(super) fn after(
        &mut self,
        seen: Seen,
        now: Moment,
        exists: impl Fn(&Path) -> bool,
    ) -> Agents {
        self.moved_at = Some(now.at);
        self.entries.retain(|entry| {
            !seen.of_atlas.contains(&entry.agent.pid) && exists(&entry.agent.folder)
        });
        for entry in &mut self.entries {
            entry.program = entry.program_in(&seen.starts);
        }
        for agent in seen.at_work {
            let here = Entry {
                agent,
                last_here: now,
                program: Program::Running,
            };
            match self.entries.iter_mut().find(|entry| entry.is(&here.agent)) {
                Some(entry) => *entry = here,
                None => self.entries.push(here),
            }
        }
        self.entries
            .sort_by_key(|entry| Reverse(entry.last_here.at));
        let mut left = 0;
        self.entries.retain(|entry| {
            left += usize::from(!entry.works_at(now.at));
            entry.works_at(now.at) || left <= MAX_LEFT
        });
        self.last_told()
    }

    /// What the last whole listing told, for a table that is not one. O(entries²).
    pub(super) fn last_told(&self) -> Agents {
        let Some(moved_at) = self.moved_at else {
            return Agents::default();
        };
        let (here, gone): (Vec<&Entry>, Vec<&Entry>) = self
            .entries
            .iter()
            .partition(|entry| entry.works_at(moved_at));
        let left = gone
            .into_iter()
            .filter(|entry| {
                !here
                    .iter()
                    .any(|at_work| at_work.is_program_of(&entry.agent))
            })
            .map(|entry| Left {
                agent: entry.agent.clone(),
                last_here_ms: entry.last_here.epoch_ms,
                program: entry.program,
            })
            .collect();
        let mut at_work: Vec<AgentProcess> =
            here.into_iter().map(|entry| entry.agent.clone()).collect();
        at_work.sort_by(|a, b| (a.pid, &a.folder).cmp(&(b.pid, &b.folder)));
        Agents { at_work, left }
    }
}
