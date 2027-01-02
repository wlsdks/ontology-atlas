//! What whoever opens a run says of each call before it goes, and how what a turn changes is kept so that it
//! can be undone. Each is asked on a thread of the terminal's own.

use std::fmt;
use std::sync::Arc;
use std::time::{Instant, SystemTime};

use agent_talk::program::ToolCall;
use agent_talk::{RunsOn, TurnLimit, WhyHeldBack, WhyNoUndo, WriteNote, WrittenBy};
use machine_calls::process_key::ProcessKey;
use serde_json::{Map, Value};

/// A call as the agent tells of it before it runs.
#[derive(Clone, Copy)]
pub struct CallToJudge<'a> {
    /// By which the agent names it to the tool as well.
    pub id: &'a str,
    pub tool: &'a str,
    /// By an agent that the one the person talks to began.
    pub is_of_a_helper: bool,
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

    /// Whether it ever says no to a call. One that never does is not asked about a limit either, and a call goes
    /// where it does not answer.
    fn may_hold_back(&self) -> bool {
        true
    }

    /// Why no call goes any more, also one that cannot be read and one the person lets go.
    fn refuses_all(&self) -> Option<WhyHeldBack> {
        None
    }

    /// `None` for a run whose changes are not kept here.
    fn keeps_turns(&self) -> Option<Box<dyn KeepsTurns>>;

    /// The agent of the run is this process. Never told where that cannot be found.
    fn runs_as(&self, _agent: ProcessKey) {}

    /// In the order it happens, and before a call that comes later is judged. Whoever hears every terminal
    /// waits for it.
    fn hears_of_a_turn(&self, _what: OfATurn) {}

    /// The person lets this call go. The agent is told only after this returns.
    fn is_let_go(&self, _call: &CallLetGo) {}
}

/// The turns of messages that say [who wrote them](crate::OwnMessage::written_by). What is typed in the
/// terminal and what the agent begins by itself has none.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OfATurn {
    /// Any before it is over.
    Begins {
        by: WrittenBy,
        limit: TurnLimit,
    },
    /// The open one is held to more from here on.
    IsHeldTo(TurnLimit),
    IsOver,
    /// Its agent or its terminal ended, and no turn begins any more.
    TheRunEnded,
}

/// A call of a server that was handed to the run alone.
pub struct CallLetGo {
    pub id: String,
    pub tool: String,
    pub input: Map<String, Value>,
}

/// As the program tells it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CallEnd {
    Done,
    /// What it wrote until then, if anything, nobody says.
    FailedOrStopped,
}

/// A key of the person's in the terminal that may be a yes, a no or no answer to a question there.
#[derive(Debug, Clone, Copy)]
pub struct AnswerKey {
    pub pressed: SystemTime,
    /// The program has it by then at the latest.
    pub goes_at: Instant,
}

/// Whether what stood before a key is told from what a call writes after it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Parted {
    InTime,
    /// The key need not wait, as it would in vain.
    NotYet,
}

/// Told in order. No call of it is made while another runs.
pub trait KeepsTurns: Send {
    /// What is told next was heard at `_at`. It may have waited for what was told before.
    fn hears(&mut self, _at: SystemTime) {}
    /// Before anything is written. The name the undo of the turn has. `still_running` are the calls of
    /// helpers that began in the turn before, and `left_running` says whether it left a program behind.
    fn begin(
        &mut self,
        still_running: &[String],
        left_running: RunsOn,
    ) -> Result<String, WhyNoUndo>;
    /// `call` may write from now on. It still waits, so what stands changed is not its own.
    fn before_a_write(&mut self, call: &str, writes: &MayWrite);
    /// [`Self::before_a_write`] of `call` took too long, and it went before that was done.
    fn went_meanwhile(&mut self, _call: &str) {}
    /// The same of a call that nobody could wait for.
    fn may_have_written(&mut self, call: &str, writes: &MayWrite);
    /// The person is asked whether `call` may run, and until they answer it writes nothing. `None` where nobody
    /// can say which call it is.
    fn asks(&mut self, _call: Option<&str>) {}
    /// They let `call` go, and it waits until this returns.
    fn goes_on(&mut self, _call: &str) {}
    /// They pressed `_key`, which may let any of `_calls` go and waits until this returns. Where such a call ends
    /// well, one of its keys was the yes.
    fn may_go_on(&mut self, _calls: &[&str], _key: AnswerKey) -> Parted {
        Parted::InTime
    }
    /// The program has the key since, of which [`Self::may_go_on`] said that it need not wait.
    fn may_have_gone_on(&mut self, _calls: &[&str], _key: AnswerKey) {}
    /// The same of one key among many, for which nobody is to look.
    fn may_have_gone_unseen(&mut self, _calls: &[&str]) {}
    /// The program or Atlas refused `call`, as far as was said.
    fn never_ran(&mut self, call: &str);
    fn ended(&mut self, call: &ToolCall, how: CallEnd);
    /// A call ended of which nothing was told before it ran.
    fn ended_unheard(&mut self);
    fn end(&mut self);
}
