use std::convert::Infallible;
use std::sync::Arc;

use act_door::{Attached, Opens};
use agent_talk::{GivenArguments, ItemKey, Wanted};
use atlas_contract::{Moment, Operation, Stream, wire};
use turn_engine::{Hears, OpenAsk, TalkStanding, TalkView};
use uuid::Uuid;

use crate::compositions::task_asks::reads::Reads;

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
    /// As the agent names it.
    tool: String,
    /// Whether that is of the server that Atlas gave this very run.
    is_atlas: bool,
    arguments: Arc<GivenArguments>,
    what: Arc<Wanted>,
}

/// How the agent of one terminal stands, without a word of what it said.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct AgentStanding {
    task: AskingTask,
    terminal: AskingTerminal,
    /// `NotYet` where nothing of it was ever heard, and then `stands` says nothing.
    hears: Hears,
    stands: TalkStanding,
    /// When its last turn ended. `None` while one runs, or before the first.
    turn_ended_at: Option<Moment>,
}

#[wire(output)]
#[derive(Clone, Default)]
pub(crate) struct TaskAsksSnapshot {
    /// The one that came first, first.
    asks: Vec<TaskAsk>,
    /// Of every terminal whose agent can be heard, the one opened first first.
    standings: Vec<AgentStanding>,
}

#[wire(output)]
pub(crate) enum TaskAsksItem {
    /// Takes the place of what was said of the same terminal.
    Stands {
        standing: AgentStanding,
    },
    /// The conversation of this terminal is held no more.
    Left {
        terminal: AskingTerminal,
    },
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
}

impl TaskAsk {
    pub(crate) fn of(task: Uuid, terminal: &str, ask: &OpenAsk) -> Self {
        Self {
            id: ask.id.clone(),
            task: AskingTask::of(task),
            terminal: AskingTerminal::of(terminal),
            asked_at: ask.asked_at,
            elsewhere: ask.elsewhere.clone(),
            tool: ask.tool.clone(),
            is_atlas: ask.is_atlas,
            arguments: Arc::clone(&ask.arguments),
            what: Arc::clone(&ask.what),
        }
    }
}

impl AskingTerminal {
    pub(crate) fn of(terminal: &str) -> Self {
        Self(terminal.to_owned())
    }
}

impl AgentStanding {
    pub(crate) fn of(task: Uuid, terminal: &str, view: &TalkView) -> Self {
        let last = view.turns.last();
        Self {
            task: AskingTask::of(task),
            terminal: AskingTerminal::of(terminal),
            hears: view.hears,
            stands: view.stands,
            turn_ended_at: last.and_then(|turn| turn.ended_at),
        }
    }
}

impl Operation for TaskAsks {
    const NAME: &'static str = "task_asks";
    const SUMMARY: &'static str =
        "What the agent of each started task asks the person now, and how each stands.";
}

impl Stream for TaskAsks {
    const NEVER_WAITS: &'static str = "it attaches to the one list in memory";
    type Input = TaskAsksInput;
    type Snapshot = TaskAsksSnapshot;
    type Item = TaskAsksItem;
    type Failure = Infallible;

    fn fold(present: &mut TaskAsksSnapshot, item: TaskAsksItem) {
        match item {
            TaskAsksItem::Stands { standing } => {
                let mut known = present.standings.iter_mut();
                match known.find(|one| one.terminal == standing.terminal) {
                    Some(known) => *known = standing,
                    None => present.standings.push(standing),
                }
            }
            TaskAsksItem::Left { terminal } => {
                present.standings.retain(|one| one.terminal != terminal);
            }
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
