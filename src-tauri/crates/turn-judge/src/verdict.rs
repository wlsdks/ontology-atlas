use atlas_contract::{Why, wire};

use crate::facts::Fact;
use crate::mandate::Mandate;

/// What becomes of one request of an agent.
#[derive(Debug, PartialEq, Eq)]
pub enum Verdict {
    /// This one time.
    Allow(JudgedAllow),
    Refuse(Refusal),
    AskPerson(Because),
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReadIn {
    OpenFolder,
    CodeFolder,
    /// What an app of the person shows.
    AnApp,
}

/// What an allow lets happen.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Allowed {
    /// It changes nothing, so it goes whatever the setting.
    Reads { place: ReadIn },
    /// An edit in the fix's own worktree. It needs no undo of the turn: deleting the worktree takes
    /// it back.
    EditsFix { target: String },
    /// An act in an app of the person. No undo of Atlas reaches there.
    UsesHand,
    Applies {
        /// What the conversation says was applied.
        target: String,
        /// The concept a confirmed removal deletes, which counts against the turn.
        removes: Option<String>,
    },
}

/// Why a request waits for the person.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Because {
    /// The agent asked while no turn was open.
    NoTurn,
    /// The rule holds this request.
    Rule,
    /// The model asked only to see what the write would do.
    Preview,
    ReadOnlyTurn,
    AskEveryWrite,
    /// `unknown` says why nobody can tell.
    UndoNotReady {
        unknown: Option<Why>,
    },
    /// The undo store does not copy every file it touches.
    NotCopied,
    /// The turn's own place is narrower.
    OutsideItsPlace,
    /// The agent does not run in the vault of its turn.
    AnotherFolder,
    /// It would apply, and the turn has removed as many as go without a card.
    OverBudget {
        target: String,
        removes: String,
    },
    Unknown {
        fact: Fact,
        why: Why,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Refusal {
    /// A write of Atlas's own server, asked while no turn was open.
    NoTurn,
    /// A read that names a folder the person did not open.
    OutsideOpenedFolders,
    /// A change outside the one place the turn writes in; the file, below the vault.
    OutsideItsPlace { file: String },
    /// An act in an app, in a turn that only reads.
    OnlyReads,
    /// A tool the turn was not offered.
    NotOffered,
    /// The person would be asked, and nobody can be.
    NobodyToAsk(Because),
}

/// The proof that the judge allowed one request: made by its Allow alone, and good while the mandate is
/// the one it was judged under.
#[derive(Debug, PartialEq, Eq)]
#[must_use]
pub struct JudgedAllow {
    under: Box<Mandate>,
    allowed: Allowed,
}

impl JudgedAllow {
    pub(crate) fn under(mandate: &Mandate, allowed: Allowed) -> Self {
        Self {
            under: Box::new(mandate.clone()),
            allowed,
        }
    }

    /// Whether the mandate was narrowed since, or is another turn's: then nothing may be answered
    /// with it.
    pub fn is_stale(&self, mandate: &Mandate) -> bool {
        *self.under != *mandate
    }

    pub fn into_allowed(self) -> Allowed {
        self.allowed
    }
}
