//! What the agents of started tasks do and ask of the person, as the root lends it to the menu bar: who
//! asks, what it says once the panel is open, and the way to answer.

use std::path::PathBuf;
use std::sync::Arc;

use agent_talk::Wanted;
use atlas_contract::Moment;
use futures_util::future::BoxFuture;
use futures_util::stream::BoxStream;

/// One request that waits, without a word of it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Request {
    /// What is asked under one id never changes.
    pub(crate) id: String,
    /// The terminal its agent runs in.
    pub(crate) terminal: String,
    pub(crate) asked_at: Option<Moment>,
    pub(crate) task: Arc<Task>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Task {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) folder: PathBuf,
    pub(crate) repository: PathBuf,
}

/// How the agent of one terminal stands, of those that tell it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct AgentNow {
    /// The id of its task.
    pub(crate) task: String,
    pub(crate) terminal: String,
    pub(crate) doing: TaskDoing,
    /// When its last turn ended, where one did.
    pub(crate) turn_ended_at: Option<Moment>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TaskDoing {
    Works,
    /// It waits for the person in the middle of its work, as a session list and a request say too.
    Asks,
    /// The same, and nothing but its own terminal says so.
    WaitsInItsTerminal {
        wish: TerminalWish,
        since: Option<Moment>,
    },
    /// It waits for its next message, and does not say that it ended a work.
    Rests,
    /// It came to rest by itself.
    Finished,
    /// It was stopped, it failed, it is gone, or nobody can tell.
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) enum TerminalWish {
    Leave,
    Answer,
    SignIn,
    /// It does not say for what it waits.
    Unsaid,
}

/// What is known now of all agents of tasks.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct TasksNow {
    /// All that wait, the first asked first.
    pub(crate) requests: Vec<Request>,
    pub(crate) agents: Vec<AgentNow>,
}

/// Of one request, word for word. It has no `Debug`, so that none of it comes into a log.
pub(crate) struct Words {
    pub(crate) what: Arc<Wanted>,
    /// The folder the agent works in, where that is not in the task's.
    pub(crate) elsewhere: Option<String>,
}

/// All that can be said in the panel.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum Answer {
    AllowOnce,
    Deny,
}

/// What became of a press.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Became {
    Sent,
    /// The request can be answered here no more. Nothing was sent.
    TooLate,
    /// The disk has no room for the line a leave needs. Nothing was sent.
    NotNoted,
    /// Nothing was sent, and the request may still wait.
    NotSent,
    CannotTell,
}

/// Gives a request the answer the person pressed in the panel. Whoever calls it says that the person did.
pub(crate) type AnswersForThePerson =
    Box<dyn Fn(String, Answer) -> BoxFuture<'static, Became> + Send + Sync>;

pub(crate) struct AsksOfTasks {
    /// Each time a request came or went, or an agent changed what it does.
    pub(crate) follow: fn(&tauri::AppHandle) -> BoxStream<'static, TasksNow>,
    /// `None` for a task that is on the list no more.
    pub(crate) task: fn(&tauri::AppHandle, &str) -> Option<Task>,
    /// `None` for one that waits no more.
    pub(crate) words: fn(&tauri::AppHandle, &str) -> Option<Words>,
    /// The programs that run in a terminal now, by their numbers.
    pub(crate) programs_in: fn(&tauri::AppHandle, &str) -> Vec<u32>,
    pub(crate) answers_for_the_person: AnswersForThePerson,
}
