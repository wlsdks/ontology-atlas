//! What whoever opens a run says of each call before it goes, and how what a turn changes is kept so that it
//! can be undone. Each is asked on a thread of the terminal's own.

use std::fmt;
use std::sync::Arc;
use std::time::SystemTime;

use agent_talk::{TurnLimit, WhyHeldBack, WhyNoUndo, WriteNote};
use serde_json::{Map, Value};

/// A call as Claude Code tells of it before it runs.
#[derive(Clone, Copy)]
pub struct CallToJudge<'a> {
    pub tool: &'a str,
    pub input: &'a Map<String, Value>,
    /// Where the server of the tool was set up, in Claude Code's word.
    pub server_from: Option<&'a str>,
    /// The mode it is in, in its own word.
    pub mode: Option<&'a str>,
    /// The folder it works in.
    pub folder: Option<&'a str>,
}

pub struct Judged {
    pub goes: Goes,
    /// Of what it writes, for the person once it is written.
    pub notes: Vec<WriteNote>,
    pub may_write: MayWrite,
}

/// What a call may change in the folder whose turns are kept.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MayWrite {
    Nothing,
    AnyFile,
    OneFile {
        /// Below the folder.
        path: String,
        /// `None` where nobody can work out what it leaves there.
        text: Option<LeftText>,
    },
}

/// The words of a call, which are printed nowhere.
#[derive(Clone, PartialEq, Eq)]
pub struct LeftText(pub Arc<str>);

impl fmt::Debug for LeftText {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("LeftText")
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Goes {
    AsClaudeCodeFinds,
    Unasked,
    OnlyAsked,
    /// The person is not asked.
    No(WhyHeldBack),
}

pub trait JudgesCalls: Send + Sync {
    /// Claude Code waits for it, so it takes a moment at most.
    fn judge(&self, call: &CallToJudge<'_>, limit: TurnLimit) -> Judged;

    /// `None` for a run whose changes are not kept here.
    fn keeps_turns(&self) -> Option<Box<dyn KeepsTurns>>;
}

/// The calls that a question of Claude Code's can be of: it does not say which.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AskedOf {
    /// Never none. A single one is certain.
    OneOf(Vec<String>),
    NotKnown,
}

/// Told in order. No call of it is made while another runs.
pub trait KeepsTurns: Send {
    /// Before anything is written. The name the undo of the turn has. `still_running` are the calls of
    /// helpers that began in the turn before.
    fn begin(&mut self, still_running: &[String]) -> Result<String, WhyNoUndo>;
    /// `call` may write from now on. It still waits, so what stands changed is not its own.
    fn before_a_write(&mut self, call: &str, writes: &MayWrite);
    /// The same of a call that nobody could wait for.
    fn writes_since(&mut self, call: &str, writes: &MayWrite, since: SystemTime);
    /// The person is asked `question`, and a call waits for their answer.
    fn is_asked(&mut self, question: &str, of: AskedOf);
    /// The person lets it go, or answers it where nobody else hears how. Its call waits until this returns.
    fn before_it_is_let_go(&mut self, question: &str);
    /// The same where nobody could wait for it.
    fn is_let_go_since(&mut self, question: &str, since: SystemTime);
    fn is_refused(&mut self, question: &str);
    /// Claude Code or Atlas refused `call`, as far as was said: that it ended proves that it ran.
    fn never_ran(&mut self, call: &str);
    /// `at` is when Claude Code reported it.
    fn ended(&mut self, call: &str, at: SystemTime);
    fn end(&mut self);
}
