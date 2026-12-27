//! What whoever opens a run says of each call before it goes, and how what a turn changes is kept so that it
//! can be undone. Each is asked on a thread of the terminal's own.

use std::fmt;
use std::sync::Arc;

use agent_talk::program::ToolCall;
use agent_talk::{RunsOn, TurnLimit, WhyHeldBack, WhyNoUndo, WriteNote};
use serde_json::{Map, Value};

/// A call as the agent tells of it before it runs.
#[derive(Clone, Copy)]
pub struct CallToJudge<'a> {
    pub tool: &'a str,
    pub input: &'a Map<String, Value>,
    /// Where the server of the tool was set up, in the program's own word.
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
    /// Whatever a command changes. It may leave a program behind that goes on.
    WhatACommandChanges,
    /// Whatever a tool changes that tells nobody of it.
    WhatNobodyTells,
    /// The tool leaves a receipt of each file.
    WhatItsReceiptsSay,
    Files(Vec<FileToWrite>),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileToWrite {
    /// Below the folder.
    pub path: String,
    pub stands: Stands,
    pub leaves: Leaves,
    pub stood_until_then: StoodUntilThen,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Leaves {
    NoFile,
    Text(LeftText),
    /// Nobody can work it out.
    NotKnown,
}

/// Whether what stood in a file as its call was judged is what the call wrote over later. Somebody may have
/// saved in between.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StoodUntilThen {
    /// The call would have failed, or left another text.
    Surely,
    /// Where this other file of the call holds what was worked out for it.
    IfItWentTo(String),
    NotKnown,
}

/// What stands in the file of a call as it is judged.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Stands {
    NoFile,
    Text(LeftText),
    /// It is no UTF-8.
    Bytes(Arc<[u8]>),
    NotRead,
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
    AsTheProgramFinds,
    Unasked,
    OnlyAsked,
    /// The person is not asked.
    No(WhyHeldBack),
}

pub trait JudgesCalls: Send + Sync {
    /// The agent waits for it, so it takes a moment at most.
    fn judge(&self, call: &CallToJudge<'_>, limit: TurnLimit) -> Judged;

    /// `None` for a run whose changes are not kept here.
    fn keeps_turns(&self) -> Option<Box<dyn KeepsTurns>>;
}

/// Told in order. No call of it is made while another runs.
/// As the program tells it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CallEnd {
    Done,
    /// What it wrote until then, if anything, nobody says.
    FailedOrStopped,
}

pub trait KeepsTurns: Send {
    /// Before anything is written. The name the undo of the turn has. `still_running` are the calls of
    /// helpers that began in the turn before, and `left_running` says whether it left a program behind.
    fn begin(
        &mut self,
        still_running: &[String],
        left_running: RunsOn,
    ) -> Result<String, WhyNoUndo>;
    /// `call` may write from now on. It still waits, so what stands changed is not its own.
    fn before_a_write(&mut self, call: &str, writes: &MayWrite);
    /// The same of a call that nobody could wait for.
    fn may_have_written(&mut self, call: &str, writes: &MayWrite);
    /// The program or Atlas refused `call`, as far as was said.
    fn never_ran(&mut self, call: &str);
    fn ended(&mut self, call: &ToolCall, how: CallEnd);
    /// A call ended of which nothing was told before it ran.
    fn ended_unheard(&mut self);
    fn end(&mut self);
}
