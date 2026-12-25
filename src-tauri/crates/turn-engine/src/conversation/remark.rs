//! What Atlas says in a conversation, as codes and facts: the words are the page's.

use super::cards::{CallDoes, Subject};
use agent_protocol::{Json, ModeId};
use atlas_contract::wire;

#[derive(Debug, Clone, PartialEq, Eq)]
#[wire(output)]
pub enum Remark {
    /// A rule of Atlas's own allowed it.
    AllowedByRule {
        subject: Subject,
    },
    /// It applied because not every write asks.
    AppliedUnasked {
        subject: Subject,
    },
    RefusedByRule {
        refusal: Refusal,
    },
    /// The agent took its question back.
    QuestionWithdrawn {
        subject: Subject,
    },
    /// It was allowed just before a stop, so it may have happened whatever the agent says of it.
    StoppedAfterAllow {
        subject: Subject,
        may: CallDoes,
    },
    /// A change the agent did not describe was refused. Once for all of them after a request.
    UnstatedChange,
    EndedEarly {
        how: EndedEarly,
    },
    /// The history stopped in the middle: the agent could not load the rest, and a new one opened.
    HistoryCutShort,
    /// The agent could not load the conversation, and a new one opened.
    NotReopened,
    /// Every write is to ask, and the program ended with what it was allowed for good. The next request
    /// has it begin again.
    AllowTakenBack,
    /// The program moved itself.
    ModeMoved {
        from: Option<ModeId>,
        to: ModeId,
        into: MovedInto,
    },
    /// Atlas is asking the program to go back to a mode that asks.
    ModeSettingBack {
        from: Option<ModeId>,
        to: ModeId,
    },
    ModeSetBack {
        from: Option<ModeId>,
        to: ModeId,
    },
    ModeNotSetBack {
        from: Option<ModeId>,
    },
    /// The program could not be set back, so its turn is being stopped: it may have written.
    ModeStopped {
        from: Option<ModeId>,
    },
    /// The work's own mode was not taken, so each command asks.
    CommandsAsk,
    /// What the holder of the program knows and the program does not say.
    Holder {
        says: HolderRemark,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
#[wire(output)]
pub enum HolderRemark {
    /// The program was started without what makes it ask outside the folder.
    GateOff,
    CommandsAsk,
    /// Writes ask, because what they change could not be undone yet.
    UndoNotReady,
    /// Writes ask for the whole turn; `reason` is the undo store's own code.
    UndoUnavailable {
        reason: String,
    },
}

/// Why an answer is not whole.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[wire(output)]
pub enum EndedEarly {
    Stopped,
    /// Stopped with nothing answered and nothing allowed.
    StoppedBeforeAnswer,
    Failed,
    /// The agent ended the whole turn over one refusal.
    OnRefusal,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[wire(output)]
pub enum MovedInto {
    Asking,
    Unchecked,
    /// The gate is off.
    NeverAsking,
    Profile,
}

/// A write refused without a card.
#[derive(Debug, Clone, PartialEq, Eq)]
#[wire(output)]
pub struct Refusal {
    pub subject: Subject,
    pub because: Option<RefusedBecause>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
#[wire(output)]
pub enum RefusedBecause {
    /// The turn may write in this folder of the vault only.
    OnlyFolder { folder: String },
    /// The problems found in the document, in the shape of the judge that found them.
    Problems { problems: Json },
}

impl Remark {
    pub(super) const fn is_work(&self) -> bool {
        matches!(
            self,
            Self::AppliedUnasked { .. }
                | Self::AllowedByRule { .. }
                | Self::StoppedAfterAllow { .. }
        )
    }
}
