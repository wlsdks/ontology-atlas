use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};

use tokio::sync::oneshot;
use turn_judge::Asking;

use super::ProgramLines;
use super::delivery::Taken;
use super::host::{AllowTaken, JudgedAnswer, Says, TurnTerms, UndoTaken};
use crate::conversation::{
    AlreadyRuns, Answered, AskId, Beginning, NextProgram, NotChosen, NotSent, ProgramEnd, Request,
    TurnId,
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

/// The last turn that was opened. Told before anybody is told of the turn, so a stop of a later one names
/// none there ever was.
#[derive(Debug, Clone, Default)]
pub(super) struct LastTurn(Arc<AtomicU32>);

impl LastTurn {
    pub(super) fn is(&self, turn: TurnId) {
        self.0.store(turn.number(), Ordering::Release);
    }

    pub(super) fn has_opened(&self, turn: TurnId) -> bool {
        turn.number() <= self.0.load(Ordering::Acquire)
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
    /// One the card offers. `None` refuses, also where the program offers no such answer.
    pub option: Option<OptionId>,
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
        oneshot::Sender<Taken<Result<TurnId, NotSent>>>,
    ),
    Answer(PersonAnswer, oneshot::Sender<Taken<Answered>>),
    Allow(Box<JudgedAnswer>, oneshot::Sender<Taken<AllowTaken>>),
    ChooseModel(ModelId, oneshot::Sender<Taken<Result<(), NotChosen>>>),
    ChooseMode(ModeId, oneshot::Sender<Taken<Result<(), NotChosen>>>),
    EndForKeptAllow(NextProgram, oneshot::Sender<()>),
    /// The ones below answer what the conversation had its host do; `None` is a host that let the
    /// question go.
    Judged(AskId, Option<Box<Says>>),
    /// An allow never reached the conversation.
    NotAllowed(AskId),
    UndoTaken(TurnId, Option<UndoTaken>),
    Wrote(LineId, Reached),
}
