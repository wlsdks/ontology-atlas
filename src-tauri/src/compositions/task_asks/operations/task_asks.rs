use std::convert::Infallible;

use act_door::{Attached, Opens};
use atlas_contract::{Operation, Stream, wire};
use started_work::{AskId, TaskAsk};

use crate::compositions::task_asks::reads::Reads;

pub(crate) struct TaskAsks;

#[wire(input)]
pub(crate) struct TaskAsksInput {}

#[wire(output)]
#[derive(Clone, Default)]
pub(crate) struct TaskAsksSnapshot {
    /// The one that came first, first.
    asks: Vec<TaskAsk>,
}

#[wire(output)]
pub(crate) enum TaskAsksItem {
    Came {
        ask: TaskAsk,
    },
    /// It was answered, here or on its terminal, or its agent waits no more.
    Went {
        id: AskId,
    },
}

impl Operation for TaskAsks {
    const NAME: &'static str = "task_asks";
    const SUMMARY: &'static str = "What the agent of each started task asks the person now.";
}

impl Stream for TaskAsks {
    const NEVER_WAITS: &'static str = "it attaches to the one list in memory";
    type Input = TaskAsksInput;
    type Snapshot = TaskAsksSnapshot;
    type Item = TaskAsksItem;
    type Failure = Infallible;

    fn fold(present: &mut TaskAsksSnapshot, item: TaskAsksItem) {
        match item {
            TaskAsksItem::Came { ask } => present.asks.push(ask),
            TaskAsksItem::Went { id } => present.asks.retain(|ask| ask.id != id),
        }
    }
}

impl Opens<TaskAsks> for Reads {
    fn open(&self, _: TaskAsksInput) -> Result<Attached<TaskAsks>, Infallible> {
        Ok(self.told.owner.attach())
    }
}

#[cfg(all(test, target_os = "macos"))]
#[path = "task_asks_tests.rs"]
mod tests;
