//! What a conversation has others do, in the order it must happen.

use super::cards::{AskId, Asked};
use super::ended_early::EndedRequest;
use super::turn::{OpenedBy, TurnId, TurnOutcome};
use super::view::Change;
use crate::protocol::client::{CallFailure, Notice};
use agent_protocol::{AtlasSaid, ModeId, ModelId, RpcError, SessionId};

#[derive(Debug, Clone, PartialEq)]
pub enum Effect {
    /// Goes to the program's input, whole and before any later one.
    Write(AtlasSaid),
    Publish(Change),
    /// Waits for [`super::Conversation::judged`].
    Judge(Asked),
    TurnOpened {
        turn: TurnId,
        by: OpenedBy,
    },
    /// Told each time it changes.
    Stands(Standing),
    TurnEnded {
        turn: TurnId,
        outcome: TurnOutcome,
    },
    /// The whole process group is to be ended, and [`super::Conversation::program_ended`] told.
    EndProgram(EndBecause),
    /// To be handed back when a conversation opens ([`super::Beginning::remembered`]).
    Remember(Remembered),
    /// The person chose this model.
    RememberModel(ModelId),
    Log(LogNote),
}

/// Who is to act next.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Standing {
    NoProgram,
    Starting,
    Rests,
    Works(TurnId),
    /// On this card, the first of those open. `turn` is `None` when it was asked with no turn open.
    WaitsForPerson {
        card: AskId,
        turn: Option<TurnId>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EndBecause {
    /// A stopped turn did not end in time. The conversation opens again from the agent's own session.
    StopUnanswered,
    /// The conversation did not open, or not with a program known to ask.
    NotOpened,
    /// An answer did not reach it, and it waits for one; or a request did not, whole.
    NotWritten,
    /// Every write is to ask, and the program goes on by an allow it was given for good.
    KeepsAnAllow,
    /// Whoever read what it says stopped, without a word of its end.
    NotHeard,
    /// Nobody holds the conversation any more.
    LetGo,
}

/// What another program would do about an allow this one keeps in a file, once every write is to ask.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NextProgram {
    /// It is told to ask about it as it begins.
    Asks,
    /// This one was told so too, and may go by it all the same.
    DoesTheSame,
}

/// What a program does not bring back with a conversation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Remembered {
    pub session: SessionId,
    pub what: Memory,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Memory {
    /// The mode the person last saw the conversation in.
    SeenMode(ModeId),
    EndedEarly(EndedRequest),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LogNote {
    Protocol(Notice),
    /// The program could not read a line of Atlas: a stop may be lost, which its deadline covers.
    LineLost(RpcError),
    AnswerNotWritten,
    /// It has more questions open than anyone answers, and this one was refused.
    TooManyQuestions,
    NotLoaded(CallFailure),
    NotListed(CallFailure),
    ModelNotSet(CallFailure),
}
