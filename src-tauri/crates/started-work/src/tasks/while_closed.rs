//! What a person who comes back is told of the tasks that went on without Atlas.

use atlas_contract::{Moment, wire};

use super::StartedWork;
use super::ends::EndedTask;

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WhileClosed {
    pub closed_at: Moment,
    pub opened_at: Moment,
    /// Of each whose agent went on, the first started first. None where only a project's own terminals did.
    pub tasks: Vec<TaskMeanwhile>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TaskMeanwhile {
    pub task: EndedTask,
    pub terminal: String,
    pub did: DidMeanwhile,
    /// When something was drawn in its terminal, in turn.
    pub worked: Vec<WorkedSpan>,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WorkedSpan {
    pub began_at: Moment,
    pub ended_at: Moment,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DidMeanwhile {
    /// A question or a menu stands in its terminal.
    Asks {
        /// As far as its conversation tells. `None` where that conversation could not be read.
        asked_at: Option<Moment>,
        /// The rows of its screen.
        screen: Vec<String>,
    },
    /// What the agent runs on gave up on it.
    Failed {
        at: Moment,
    },
    Finished {
        at: Moment,
    },
    Works {},
    /// The agent left by itself.
    Left {},
    /// It had nothing to do all the while.
    Rested {},
}

impl StartedWork {
    /// What the tasks did while Atlas was closed. `None` where nothing came back.
    pub fn while_closed(&self) -> Option<WhileClosed> {
        self.bring_back();
        self.held().while_closed.clone()
    }
}
