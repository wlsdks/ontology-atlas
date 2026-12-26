//! What the store answers the page: a begun turn, a conversation's changes and an undo.

use atlas_contract::PageType;
use serde::Serialize;

use crate::conversation_record::{ChangedByOthers, NotSeen};
use crate::cut_short_turn::CutShortTurn;
use crate::held_back::HeldBack;
use crate::told_turn::WhyCannotTell;
use crate::vault_scan::ScanCost;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnBegun {
    pub turn_id: String,
    pub cost: ScanCost,
    pub elapsed_ms: u64,
    /// Every copy the store keeps for this vault, after the scan.
    pub store_bytes: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, PageType)]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs")]
#[serde(rename_all = "camelCase")]
pub enum FileChange {
    Created,
    Modified,
    Deleted,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, PageType)]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs")]
#[serde(rename_all = "camelCase")]
pub struct ChangedFile {
    pub path: String,
    pub change: FileChange,
    /// Why the file keeps its group from being put back, `None` when it does not.
    pub held_back: Option<HeldBack>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangedGroup {
    pub id: String,
    pub turn: u32,
    pub undone: bool,
    /// An undo of this group was cut short: some of its files are back and some are not, until the
    /// next undo finishes it.
    pub undo_unfinished: bool,
    /// The agent was at work so long that a save another program made meanwhile may be in here,
    /// and an undo would take it back too.
    pub may_hold_others: bool,
    pub files: Vec<ChangedFile>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversationChanges {
    pub conversation_id: String,
    /// Oldest first.
    pub groups: Vec<ChangedGroup>,
    /// The last turn's final scan failed: its changes are not listed yet and are recorded by the
    /// next turn's start or the next undo.
    pub unrecorded: bool,
    /// The app ended during a turn of this conversation, with writes no group lists.
    pub cut_short: Option<CutShortTurn>,
    /// Folders a turn's scans could not list whole: what changed below them is in no group, and
    /// an undo leaves it as it is.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub not_seen: Vec<NotSeen>,
    /// Files that changed during a turn while no tool of it was writing: an undo leaves them.
    pub changed_by_others: Vec<ChangedByOthers>,
    /// Files that the agent or somebody else changed during a turn, and Atlas cannot tell which: no undo of
    /// the turn takes them. Each is given back by its own `id`, once the person saw both texts.
    pub cannot_tell: Vec<CannotTell>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, PageType)]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs")]
#[serde(rename_all = "camelCase")]
pub struct CannotTell {
    /// Another one once either text is another.
    pub id: String,
    pub turn: u32,
    pub undone: bool,
    /// `None` of one that an earlier Atlas recorded.
    pub why: Option<WhyCannotTell>,
    #[serde(flatten)]
    pub file: ChangedFile,
    /// What giving it back leaves.
    pub before: ShownText,
    pub after: ShownText,
}

/// One of the two texts the person decides between.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, PageType)]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs")]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum ShownText {
    NoFile,
    Text {
        text: String,
    },
    TooLong,
    NotText,
    /// Its copy is damaged or gone.
    NotKept,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RefusedFile {
    pub path: String,
    pub reason: HeldBack,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RefusedGroup {
    pub id: String,
    /// The files that held the group back.
    pub files: Vec<RefusedFile>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoOutcome {
    pub restored: Vec<String>,
    pub refused: Vec<RefusedGroup>,
    pub changes: ConversationChanges,
}
