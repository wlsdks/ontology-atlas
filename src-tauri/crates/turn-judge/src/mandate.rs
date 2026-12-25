use std::collections::BTreeSet;

use crate::opened_folders::OpenedFolders;
use crate::verdict::Because;

/// The person's setting Ask before every write, as it stands when a write is judged.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Asking {
    EveryWrite,
    ByTheRule,
}

/// Who started a turn, which says whether somebody can always be asked.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StartedBy {
    Person,
    /// A run of standing work, which asks only while it has a free card.
    Run,
}

/// What a turn was started for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Work {
    Changes,
    /// A plan or an investigation: whatever it would change is asked about.
    ReadOnly,
}

/// A narrower place than the vault for what a turn changes, fixed as it starts.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Within {
    /// The vault's `organization/` folder: a file elsewhere in the vault is refused. A write of the
    /// Atlas server names a concept and no file, and goes by the rule of its tool.
    Organization,
    /// The worktree of the fix the turn works on; a change of the vault is asked about.
    FixWorktree,
}

/// The names of the app's own operations a turn may call as tools.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct TurnTools(BTreeSet<String>);

impl<Name: Into<String>> FromIterator<Name> for TurnTools {
    fn from_iter<Names: IntoIterator<Item = Name>>(names: Names) -> Self {
        Self(names.into_iter().map(Into::into).collect())
    }
}

/// One turn of one conversation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TurnId {
    pub conversation: String,
    pub turn: String,
}

/// What a turn is started with, from the settings of that moment.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TurnStart {
    pub turn: TurnId,
    pub started_by: StartedBy,
    /// The vault it may write in, and the project beside it that it may read.
    pub folders: OpenedFolders,
    pub asking: Asking,
    pub work: Work,
    pub within: Option<Within>,
    pub tools: TurnTools,
}

/// One step that takes something from a turn. None gives anything back.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Narrowing {
    AskEveryWrite,
    ReadOnly,
    /// Of the tools it is offered, these alone.
    Tools(TurnTools),
}

/// What one turn may do without the person. Only [`crate::judge`] reads it, and only
/// [`Mandate::narrow`] changes it. An answer judged under a copy holds only while the copy is equal
/// to the one the turn has.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Mandate(TurnStart);

impl Mandate {
    pub const fn new(start: TurnStart) -> Self {
        Self(start)
    }

    /// The mandate of a turn that goes on after Atlas was away: as it was last narrowed, and no
    /// wider than the setting is now.
    pub fn made_again(mut kept: Self, setting: Asking) -> Self {
        if setting == Asking::EveryWrite {
            kept.narrow(Narrowing::AskEveryWrite);
        }
        kept
    }

    pub fn narrow(&mut self, by: Narrowing) {
        let Self(turn) = self;
        match by {
            Narrowing::AskEveryWrite => turn.asking = Asking::EveryWrite,
            Narrowing::ReadOnly => turn.work = Work::ReadOnly,
            Narrowing::Tools(kept) => turn.tools.0.retain(|tool| kept.0.contains(tool)),
        }
    }

    /// `path` as the vault's own files name it; `None` outside the vault, and for the vault itself.
    pub fn names_in_the_vault(&self, path: &str) -> Option<String> {
        let names = self.0.folders.names_below_the_vault(path)?;
        (!names.is_empty()).then(|| names.join("/"))
    }

    pub(crate) const fn turn(&self) -> &TurnId {
        &self.0.turn
    }

    pub(crate) const fn started_by(&self) -> StartedBy {
        self.0.started_by
    }

    pub(crate) const fn folders(&self) -> &OpenedFolders {
        &self.0.folders
    }

    pub(crate) fn offers(&self, tool: &str) -> bool {
        self.0.tools.0.contains(tool)
    }

    pub(crate) fn is_only(&self, place: Within) -> bool {
        self.0.within == Some(place)
    }

    pub(crate) const fn may_change_the_vault(&self) -> Result<(), Because> {
        match self.0.within {
            None | Some(Within::Organization) => Ok(()),
            Some(Within::FixWorktree) => Err(Because::OutsideItsPlace),
        }
    }

    /// Whether anything may change without the person, wherever it lies.
    pub(crate) const fn may_change(&self) -> Result<(), Because> {
        match (self.0.work, self.0.asking) {
            (Work::ReadOnly, _) => Err(Because::ReadOnlyTurn),
            (Work::Changes, Asking::EveryWrite) => Err(Because::AskEveryWrite),
            (Work::Changes, Asking::ByTheRule) => Ok(()),
        }
    }
}
