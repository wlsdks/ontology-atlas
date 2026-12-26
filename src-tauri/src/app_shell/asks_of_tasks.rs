//! What the agents of started tasks ask of the person, as the root lends it to the menu bar: who asks,
//! what it says once the panel is open, and the way to answer.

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
    /// All that wait, the first asked first, each time one came or went.
    pub(crate) follow: fn(&tauri::AppHandle) -> BoxStream<'static, Vec<Request>>,
    /// `None` for one that waits no more.
    pub(crate) words: fn(&tauri::AppHandle, &str) -> Option<Words>,
    /// The programs that run in a terminal now, by their numbers.
    pub(crate) programs_in: fn(&tauri::AppHandle, &str) -> Vec<u32>,
    pub(crate) answers_for_the_person: AnswersForThePerson,
}
