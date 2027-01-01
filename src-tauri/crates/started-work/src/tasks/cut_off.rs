//! Which tasks had their agent open when Atlas ended, so that a person goes on with all of them at once.

use uuid::Uuid;

use super::coming_back::IsSaved;
use super::{StartedWork, Task};
use crate::answers::{CutOff, Refusal, TaskTerminal};
use crate::kept_lines::WithoutALine;
use crate::terminals;

/// Whether the agent of a task is open, as far as its line has to know.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum ItsAgent {
    /// None was opened, or it left or was ended while Atlas ran.
    Gone,
    Open,
    /// It was open as an earlier run of Atlas ended, and none was opened since.
    CutOff(CutOff),
}

impl ItsAgent {
    pub(super) fn of_an_earlier_run(was_open: bool, is_turn_open: bool) -> Self {
        match (was_open, is_turn_open) {
            (false, _) => Self::Gone,
            (true, true) => Self::CutOff(CutOff::AtWork),
            (true, false) => Self::CutOff(CutOff::AtRest),
        }
    }

    pub(super) fn cut_off(self) -> Option<CutOff> {
        match self {
            Self::CutOff(how) => Some(how),
            Self::Gone | Self::Open => None,
        }
    }
}

/// A task an earlier run of Atlas ended the agent of.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CutOffTask {
    pub id: Uuid,
    pub branch: String,
    pub how: CutOff,
}

impl Task {
    /// Whether its agent left since it was seen last.
    fn sees_its_agent_gone(&mut self, all: &[TaskTerminal]) -> bool {
        let is_gone = self.its_agent == ItsAgent::Open
            && !self.is_opening
            && !self.last_among(all).is_some_and(terminals::holds_agent);
        if is_gone {
            self.its_agent = ItsAgent::Gone;
        }
        is_gone
    }
}

impl StartedWork {
    /// Notes whose agent left by itself or was ended: no later run of Atlas offers to go on with those. Nothing
    /// is noted once Atlas ends, which ends the agents itself.
    pub(super) fn see_who_left(&self) {
        let left: Vec<Uuid> = {
            let mut held = self.held();
            if held.is_over {
                return;
            }
            // Listed under the lock: an agent opened since would be missing from an older list.
            let Some(all) = terminals::all(&self.host) else {
                return;
            };
            let tasks = held.tasks.iter_mut();
            let left = tasks.filter_map(|task| task.sees_its_agent_gone(&all).then_some(task.id));
            left.collect()
        };
        for id in left {
            self.keep_on(id);
        }
    }

    /// Those of `tasks` whose agent was open as an earlier Atlas ended.
    pub fn cut_off_among(&self, tasks: &[Uuid]) -> Vec<CutOffTask> {
        self.bring_back();
        let held = self.held();
        let asked = held.tasks.iter().filter(|task| tasks.contains(&task.id));
        asked
            .filter_map(|task| {
                Some(CutOffTask {
                    id: task.id,
                    branch: task.branch.clone(),
                    how: task.its_agent.cut_off()?,
                })
            })
            .collect()
    }

    /// No later run offers to go on with it again; alone it still goes on. Refused, it stays as it was.
    pub fn let_cut_off_be(&self, id: Uuid) -> Result<(), Refusal> {
        let set = |its_agent| {
            if let Some(task) = self.held().find(id) {
                task.its_agent = its_agent;
            }
        };
        let was = self.held().find(id).map(|task| task.its_agent);
        let Some(was @ ItsAgent::CutOff(_)) = was else {
            return Ok(());
        };
        set(ItsAgent::Gone);
        if self.held.save(id, WithoutALine::Leave) == IsSaved::No {
            set(was);
            return Err(Refusal::NotSaved);
        }
        Ok(())
    }
}
