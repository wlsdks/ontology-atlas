//! SPIKE. What anything that runs an agent says to a conversation, and what it is told. It names no wire.
//! Nothing here is an edge: each word says what is so now, of a thing with a name, so a word said twice
//! or late changes nothing that is known better.

use std::sync::Arc;

use crate::conversation::{CallPatch, Remark};
use agent_protocol::Json; // moves here with `ToolCallId` and `ToolKind`: plain JSON and two names, no wire

/// The runner's own name for an item. Said again, it is the same item.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct ItemKey(Arc<str>);

impl ItemKey {
    pub fn new(name: impl Into<Arc<str>>) -> Self {
        Self(name.into())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Voice {
    Agent,
    Thought,
}

#[derive(Debug)]
pub enum Said {
    Open,
    Works(Turn),
    Rests {
        turn: Turn,
        how: Ended,
        last: LastWords,
        runs_on: RunsOn,
    },
    /// A part of a message, by its place in it. There is no word for "append".
    Words {
        of: ItemKey,
        turn: Turn,
        voice: Voice,
        part: Part,
        text: String,
    },
    /// Every member that is given is what the call is now.
    Call {
        of: ItemKey,
        now: Box<CallPatch>,
    },
    /// What the person said, wherever they said it. `sent` is one that Atlas handed over.
    Person {
        of: ItemKey,
        text: String,
        to: Delivery,
    },
    Remark {
        of: ItemKey,
        says: Remark,
    },
    Removed {
        of: ItemKey,
    },
    /// All that was said before the open turn, from whoever keeps it: it replaces what was heard.
    Before(Vec<Kept>),
    Asks(Ask),
    AskOver {
        ask: ItemKey,
        how: AskEnd,
    },
    /// It asks something no word here can carry.
    AsksElsewhere,
    /// The runner knows that it missed something.
    Missed,
    Gone {
        by: GoneBy,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Kept {
    Person {
        of: ItemKey,
        text: String,
    },
    Words {
        of: ItemKey,
        voice: Voice,
        text: String,
    },
    Call {
        of: ItemKey,
        now: Box<CallPatch>,
    },
    Remark {
        of: ItemKey,
        says: Remark,
    },
}

/// `None` where the runner's program names no turn.
pub type Turn = Option<ItemKey>;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Part {
    /// By its number, from zero; `is_last` where the program says so.
    Nth { at: u32, is_last: bool },
    /// The whole message, whatever was heard of it.
    Whole,
}

/// Whoever says that a turn ended has to say what it knows of the last words.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LastWords {
    /// The wire keeps the order: all was said before.
    AllSaid,
    /// They read like this, and may still be on their way.
    Read(String),
}

/// Whether a call may go on when its turn has ended. A command left in the background does.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RunsOn {
    /// It says that nothing does, so a call whose end was not told has an unknown one.
    Nothing,
    MayBe,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Ended {
    Whole,
    Stopped,
    Failed,
    /// Something later shows that it ended; its end was not told.
    NotTold,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Delivery {
    /// Atlas handed it over; the program has not said it back.
    Handed,
    /// Said back while it worked.
    Next,
    Taken,
    /// Entered, and not said back in time. Whether it was taken is not known, so it is not sent again.
    NotConfirmed,
    /// Never entered: the text belongs in the box again.
    NotTaken,
}

/// One question, and the right to answer it once: it is no `Clone`, and the answer takes it.
#[derive(Debug)]
pub struct Ask {
    pub right: RightToAnswer,
    pub what: Wanted,
}

#[derive(Debug, PartialEq, Eq)]
pub struct RightToAnswer(ItemKey);

impl RightToAnswer {
    pub const fn of(ask: ItemKey) -> Self {
        Self(ask)
    }

    pub const fn ask(&self) -> &ItemKey {
        &self.0
    }
}

/// `started-work`'s `Wanted` in full; here what the judge and a card need of it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Wanted {
    Leave { tool: String, input: Option<Json> },
    Choice { questions: Option<Json> },
    Plan { plan: String },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AskEnd {
    /// From here.
    Answered,
    /// Somewhere else; which answer is not known.
    AnsweredThere,
    TakenBack,
    Ended,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GoneBy {
    Asked,
    Itself,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Answer {
    AllowOnce,
    Refuse { reason: Option<String> },
    Choose { picked: Vec<Vec<String>> },
}

/// What a conversation has its runner do. What came of it is only ever what the runner says after.
#[derive(Debug)]
pub enum Order {
    Send {
        of: ItemKey,
        text: String,
    },
    /// `noted` is the proof that the leave is on the disk.
    Answer {
        right: RightToAnswer,
        answer: Answer,
        noted: Noted,
    },
    Stop,
    /// Only where [`Can::unanswered_stop`] allows it.
    EndProgram,
}

/// The line of this answer is on the disk. Only a [`NoteBook`] makes one.
#[derive(Debug)]
#[must_use]
pub struct Noted(());

/// The record of what was allowed, kept by whoever owns the act log.
pub trait NoteBook {
    /// On the disk when it returns.
    fn will(&mut self, ask: &ItemKey, answer: &Answer) -> std::io::Result<()>;
    /// How the call that was let go ended.
    fn did(&mut self, call: &ItemKey, how: &str);
}

pub(super) fn noted(
    book: &mut dyn NoteBook,
    ask: &ItemKey,
    answer: &Answer,
) -> std::io::Result<Noted> {
    book.will(ask, answer).map(|()| Noted(()))
}

/// What a runner can do, as data.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Can {
    pub second_message: SecondMessage,
    pub unanswered_stop: UnansweredStop,
    pub answers: Answers,
    pub words: WordsCome,
    pub mode: Mode,
    pub comes_back: ComesBack,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SecondMessage {
    Waits,
    IsRefused,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UnansweredStop {
    EndsTheProgram,
    /// It is the person's own; Atlas ends nothing.
    LeavesIt,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Answers {
    HereOnly,
    HereOrThere,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WordsCome {
    ByPiece,
    ByLine,
    Whole,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    HeldByAtlas,
    OnlyTold,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ComesBack {
    WithItsHistory,
    FromItsFile,
    No,
}
