use std::convert::Infallible;
use std::sync::Arc;

use act_door::{Attached, Opens};
use agent_talk::{ItemKey, Wanted};
use atlas_contract::{Moment, Operation, Stream, wire};
use turn_engine::talk::OpenAsk;
use uuid::Uuid;

use crate::compositions::task_asks::reads::Reads;
use crate::compositions::task_asks::talks::InTask;

pub(crate) struct TaskAsks;

#[wire(input)]
pub(crate) struct TaskAsksInput {}

/// The id the task has in the list of started work.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct AskingTask(String);

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct AskingTerminal(String);

/// One request of a task's agent that waits for the person.
#[wire(output)]
#[derive(Clone)]
pub(crate) struct TaskAsk {
    id: ItemKey,
    task: AskingTask,
    /// The terminal the same question stands on.
    terminal: AskingTerminal,
    asked_at: Option<Moment>,
    /// The whole path of the folder the agent works in, where that is not in the task's folder.
    elsewhere: Option<String>,
    what: Arc<Wanted>,
}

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
        id: ItemKey,
    },
}

impl AskingTask {
    pub(crate) fn of(task: Uuid) -> Self {
        Self(task.to_string())
    }

    pub(crate) fn as_str(&self) -> &str {
        &self.0
    }
}

impl TaskAsk {
    pub(crate) fn of(of: &InTask, ask: &OpenAsk) -> Self {
        Self {
            id: ask.id.clone(),
            task: AskingTask::of(of.task),
            terminal: AskingTerminal(of.terminal.clone()),
            asked_at: ask.asked_at,
            elsewhere: ask.elsewhere.clone(),
            what: Arc::clone(&ask.what),
        }
    }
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
        Ok(self.talks.attach_asks())
    }
}

#[cfg(all(test, target_os = "macos"))]
#[path = "task_asks_tests.rs"]
mod tests;
