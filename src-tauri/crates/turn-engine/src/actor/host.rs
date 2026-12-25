use std::sync::Arc;

use tokio::sync::oneshot;
use turn_judge::{
    JudgeFacts, JudgedAllow, Known, Mandate, OpenedFolders, Request, StartedBy, TurnRemovals,
    TurnTools, Undo, Verdict, Within, Work,
};

use crate::conversation::{
    Answered, Asked, Change, EndBecause, LogNote, RefusedBecause, Remembered, Standing, Subject,
    TurnId, TurnOutcome,
};
use agent_protocol::{ModelId, ToolCallId};

/// What the app does for one conversation. No method waits: each begins its work, in the order it is
/// called, and one that owes an answer is given where to put it. An answer that is dropped counts as
/// the careful one.
pub trait Host: Send + 'static {
    /// The line goes to the input of the program opened last, whole and before any later one. `written` is
    /// answered once it did, and dropped with a line that never will.
    fn write(&mut self, line: String, written: oneshot::Sender<()>);
    /// The program's whole process group is to end, and its end told with its lines.
    fn end_program(&mut self, because: EndBecause);
    fn publish(&mut self, change: Change);
    fn stands(&mut self, standing: Standing);
    /// Dropped, or not answered in time, the person is asked.
    fn judge(&mut self, judging: Judging, found: oneshot::Sender<Says>);
    /// Carries the judge's allow through the door, which hands it back to
    /// [`super::ConversationHandle::allow`]. Dropped, or not back in time, the person is asked.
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
    /// Told whole, once, beside the preview that a row keeps.
    pub wants_large_answers: bool,
}

/// What a conversation is held for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HeldIn {
    /// The conversation, as Atlas names it.
    pub conversation: String,
    /// The name its sessions give the Atlas server; `None` where they have none.
    pub atlas_server: Option<String>,
}

/// One question for the judge, with all a conversation knows of it. The rest is on the disk.
#[derive(Debug)]
pub struct Judging {
    pub asked: Asked,
    pub(super) held_in: Arc<HeldIn>,
    /// `None` where the question came outside the open turn.
    pub mandate: Option<Mandate>,
    pub turn: WhatTurnDid,
}

impl Judging {
    /// What the judge is to be asked with; `None` where nobody can read what was asked.
    pub fn put<T>(&self, ask: impl FnOnce(&Request<'_>) -> T) -> Option<T> {
        self.held_in.put(&self.asked.question, ask)
    }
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
    pub(super) conversation: Arc<HeldIn>,
    pub(super) asked: Asked,
    pub(super) subject: Subject,
    pub(super) proof: JudgedAllow,
    /// Dropped with this value, which tells the conversation that nobody brought it.
    pub(super) arrives: oneshot::Sender<()>,
}

impl JudgedAnswer {
    /// The conversation it is for, as Atlas names it.
    pub fn conversation(&self) -> &str {
        &self.conversation.conversation
    }

    /// The call it lets go, where the program named one.
    pub fn call(&self) -> Option<&ToolCallId> {
        self.asked.question.call()?.tool_call_id.as_ref()
    }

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
