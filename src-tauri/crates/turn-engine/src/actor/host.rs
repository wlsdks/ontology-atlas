use tokio::sync::oneshot;
use turn_judge::{
    JudgeFacts, JudgedAllow, Known, Mandate, OpenedFolders, StartedBy, TurnRemovals, TurnTools,
    Undo, Verdict, Within, Work,
};

use crate::conversation::{
    Answered, Asked, CallDoes, EndBecause, LogNote, Published, RefusedBecause, Remembered,
    Standing, Subject, TurnId, TurnOutcome,
};
use crate::protocol::wire::{ModelId, ToolCallId};

/// What the app does for one conversation. No method waits: each begins its work, in the order it is
/// called, and one that owes an answer is given where to put it. An answer that is dropped counts as
/// the careful one.
pub trait Host: Send + 'static {
    /// The line goes to the program's input, whole and before any later one. `written` is answered
    /// once it did.
    fn write(&mut self, line: String, written: oneshot::Sender<()>);
    /// The program's whole process group is to end, and its end told with its lines.
    fn end_program(&mut self, because: EndBecause);
    fn publish(&mut self, published: Published);
    fn stands(&mut self, standing: Standing);
    /// Dropped, the person is asked.
    fn judge(&mut self, judging: Judging, found: oneshot::Sender<Found>);
    /// Carries the judge's allow through the door, which hands it back to
    /// [`super::ConversationHandle::allow`]. Dropped, the person is asked.
    fn allow(&mut self, judged: JudgedAnswer);
    fn undo(&mut self, step: UndoStep);
    fn turn_ended(&mut self, turn: TurnId, outcome: &TurnOutcome);
    fn remember(&mut self, remembered: Remembered);
    fn remember_model(&mut self, model: ModelId);
    fn log(&mut self, note: LogNote);
}

/// What a request is sent under, of the settings and the folders of that moment. Whether every write
/// asks is not among them: the conversation holds that setting itself.
#[derive(Debug, Clone)]
pub struct TurnTerms {
    pub started_by: StartedBy,
    pub folders: OpenedFolders,
    pub work: Work,
    pub within: Option<Within>,
    pub tools: TurnTools,
}

/// One question for the judge, with all a conversation knows of it. The rest is on the disk.
#[derive(Debug)]
pub struct Judging {
    pub asked: Asked,
    /// `None` where the question came outside the open turn.
    pub mandate: Option<Mandate>,
    pub turn: WhatTurnDid,
}

/// The facts a judge needs that only the conversation holds.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WhatTurnDid {
    pub undo: Known<Undo>,
    pub removals: Known<TurnRemovals>,
}

impl WhatTurnDid {
    pub(super) const NOTHING_KNOWN: Self = Self {
        undo: JudgeFacts::UNREAD.undo,
        removals: JudgeFacts::UNREAD.removals,
    };
}

/// What was found of a question.
#[derive(Debug, PartialEq, Eq)]
pub struct Found {
    pub subject: Subject,
    pub does: CallDoes,
    pub says: Says,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Says {
    Judge(Verdict),
    /// Atlas's own check of what a document says, which no setting passes over.
    RefusesTheText(RefusedBecause),
}

/// An answer the judge allowed, on its way through the door. Only the conversation it is for makes
/// one, and only that conversation takes it.
#[derive(Debug)]
#[must_use]
pub struct JudgedAnswer {
    pub(super) asked: Asked,
    pub(super) subject: Subject,
    pub(super) does: CallDoes,
    pub(super) proof: JudgedAllow,
    /// Dropped with this value, which tells the conversation that nobody brought it.
    pub(super) arrives: oneshot::Sender<()>,
}

impl JudgedAnswer {
    pub const fn asked(&self) -> &Asked {
        &self.asked
    }

    pub const fn subject(&self) -> &Subject {
        &self.subject
    }

    pub const fn proof(&self) -> &JudgedAllow {
        &self.proof
    }
}

/// What the undo store is told of a turn, in order.
#[derive(Debug)]
pub enum UndoStep {
    /// Copies what the turn can be undone to. Its request waits for the answer.
    Begin {
        turn: TurnId,
        taken: oneshot::Sender<UndoTaken>,
    },
    /// From here on a change may be this call's.
    CallBegan {
        call: ToolCallId,
        may: CallMay,
    },
    CallEnded {
        call: ToolCallId,
        may: CallMay,
    },
    /// No call runs, and one that may write has ended: what the files hold now is one step to undo.
    CloseGroup,
    End {
        turn: TurnId,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CallMay {
    OnlyRead,
    Write,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum UndoTaken {
    Ready,
    /// The turn works in no folder the store copies.
    NotForThisTurn,
    /// The store's own code.
    Unavailable {
        reason: String,
    },
}

/// What became of an answer the judge allowed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AllowTaken {
    /// It is on its way to the program.
    Sent,
    /// The turn may do less than when it was judged, so nothing was sent and it is judged again.
    JudgedAgain,
    /// Something else came first.
    NotSent(Answered),
}
