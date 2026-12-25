use atlas_contract::{Why, wire};

use crate::facts::Fact;
use crate::mandate::Mandate;
use crate::question::{Answers, Question, ShownHash};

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
}

/// What an allow lets happen.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Allowed {
    /// It changes nothing, so it goes whatever the setting.
    Reads { place: ReadIn },
    /// An edit in the fix's own worktree. It needs no undo of the turn: deleting the worktree takes
    /// it back.
    EditsFix { target: String },
    Applies {
        /// What the conversation says was applied.
        target: String,
        /// The concept a confirmed removal deletes, which counts against the turn.
        removes: Option<String>,
    },
}

/// Whether a write that waits for its undo would go with one.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WithUndo {
    /// Or the turn's budget of removals alone would hold it.
    Applies,
    Waits,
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
        with_undo: WithUndo,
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
    /// The request offers no allow for this one time, or several.
    NoSingleAllow,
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
    /// A tool the turn was not offered.
    NotOffered,
    /// The person would be asked, and nobody can be.
    NobodyToAsk(Because),
}

/// The proof that the judge allowed one request: made by its Allow alone, for the one request it
/// names, and good while the mandate is the one it was judged under.
#[derive(Debug, PartialEq, Eq)]
#[must_use]
pub struct JudgedAllow {
    under: Box<Mandate>,
    answers: Answers,
    allowed: Allowed,
}

impl JudgedAllow {
    pub(crate) fn under(mandate: &Mandate, answers: Answers, allowed: Allowed) -> Self {
        Self {
            under: Box::new(mandate.clone()),
            answers,
            allowed,
        }
    }

    /// Whether the mandate was narrowed since, or is another turn's: then nothing may be answered
    /// with it.
    pub fn is_stale(&self, mandate: &Mandate) -> bool {
        *self.under != *mandate
    }

    /// Whether this is the request that was judged, with what was shown and offered then.
    pub fn is_for(&self, conversation: &str, question: Question<'_>) -> bool {
        let (judged, shown, asked, options) = match (&self.answers, question) {
            (Answers::AProgram { request, shown, .. }, Question::OfAProgram { asked, options }) => {
                (request, shown, asked, options)
            }
            (Answers::ItsOwnTurn { request, shown }, Question::OfItsOwnTurn(asked)) => {
                (request, shown, asked, &[][..])
            }
            _ => return false,
        };
        self.under.turn().conversation == conversation
            && judged == asked.id
            && *shown == ShownHash::of(asked.shown, options)
    }

    pub const fn answers(&self) -> &Answers {
        &self.answers
    }

    pub const fn allowed(&self) -> &Allowed {
        &self.allowed
    }

    pub fn into_allowed(self) -> Allowed {
        self.allowed
    }
}
