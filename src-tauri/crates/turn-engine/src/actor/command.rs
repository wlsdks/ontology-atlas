use tokio::sync::oneshot;
use turn_judge::Asking;

use super::ProgramLines;
use super::host::{AllowTaken, JudgedAnswer, Says, TurnTerms, UndoTaken};
use crate::conversation::{
    AlreadyRuns, Answered, AskId, Beginning, NotChosen, NotSent, ProgramEnd, Request, TurnId,
};
use agent_protocol::{AgentLine, CallId, ModeId, ModelId, OptionId};

/// What never waits behind anything else.
#[derive(Debug, Clone, Copy)]
pub(super) struct Pressing {
    pub(super) asking: Asking,
    pub(super) stop: Option<TurnId>,
}

impl Pressing {
    pub(super) const fn new(asking: Asking) -> Self {
        Self { asking, stop: None }
    }
}

/// A line for a program. No later line has its number, of this program or the next.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct LineId(pub(super) u64);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Reached {
    TheProgram,
    Nobody(Lost),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Lost {
    Call(CallId),
    Answer,
    /// Its turn has a deadline already.
    Stop,
}

/// What the holder of the program hears of it, in this order: nothing comes after its end.
#[derive(Debug)]
pub enum FromProgram {
    Said(AgentLine),
    /// It is being fetched, which is no silence.
    IsFetched,
    Ended(ProgramEnd),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PersonAnswer {
    pub ask: AskId,
    pub option: OptionId,
    pub rest: Rest,
}

/// Whether the answer is for the turn's later removals too, which its card lists.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Rest {
    Asks,
    Allowed,
}

#[derive(Debug)]
pub(super) enum Command {
    Open(
        Box<Beginning>,
        oneshot::Sender<Result<ProgramLines, AlreadyRuns>>,
    ),
    Prompt(
        Request,
        Box<TurnTerms>,
        oneshot::Sender<Result<TurnId, NotSent>>,
    ),
    Answer(PersonAnswer, oneshot::Sender<Answered>),
    Allow(Box<JudgedAnswer>, oneshot::Sender<AllowTaken>),
    ChooseModel(ModelId, oneshot::Sender<Result<(), NotChosen>>),
    ChooseMode(ModeId, oneshot::Sender<Result<(), NotChosen>>),
    /// The ones below answer what the conversation had its host do; `None` is a host that let the
    /// question go.
    Judged(AskId, Option<Box<Says>>),
    /// An allow never reached the conversation.
    NotAllowed(AskId),
    UndoTaken(TurnId, Option<UndoTaken>),
    Wrote(LineId, Reached),
}
