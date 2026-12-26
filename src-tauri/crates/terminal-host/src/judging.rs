//! What whoever opens a run says of each call before it goes, and how what a turn changes is kept so that it
//! can be undone. Each is asked on a thread of the terminal's own.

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
    pub may_write: bool,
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

/// Told in order. No call of it is made while another runs.
pub trait KeepsTurns: Send {
    /// Before anything is written. The name the undo of the turn has.
    fn begin(&mut self) -> Result<String, WhyNoUndo>;
    /// `call` may write from now on. It still waits, so what stands changed is of somebody else.
    fn before_a_write(&mut self, call: &str);
    /// The same of a call that nobody could wait for.
    fn writes_since(&mut self, call: &str, since: SystemTime);
    /// The person lets go what asked them, and it waits until this returns.
    fn before_it_is_let_go(&mut self);
    fn ended(&mut self, call: &str);
    fn end(&mut self);
}
