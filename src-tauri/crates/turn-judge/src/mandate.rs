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

/// A narrower place than the vault for what a turn changes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Within {
    /// The vault's `organization/` folder; a change elsewhere in the vault is refused.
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

/// How often a mandate was narrowed.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Revision(u32);

/// One turn of one conversation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TurnId {
    pub conversation: String,
    pub turn: String,
}

/// What a turn is started with, from the settings of that moment.
#[derive(Debug, Clone)]
pub struct TurnStart {
    pub turn: TurnId,
    pub started_by: StartedBy,
    /// The vault it may write in, and the project beside it that it may read.
    pub folders: OpenedFolders,
    pub asking: Asking,
    pub work: Work,
    pub tools: TurnTools,
}

/// One step that takes something from a turn. None gives anything back.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Narrowing {
    AskEveryWrite,
    ReadOnly,
    To(Within),
    /// Of the tools it is offered, these alone.
    Tools(TurnTools),
}

/// What one turn may do without the person. Only [`crate::judge`] reads it, and only
/// [`Mandate::narrow`] changes it.
#[derive(Debug, Clone)]
pub struct Mandate {
    start: TurnStart,
    changes: Changes,
    revision: Revision,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Changes {
    InTheVault,
    Only(Within),
    /// Narrowed to two places that share none.
    Nowhere,
}

impl Mandate {
    pub const fn new(start: TurnStart) -> Self {
        Self {
            start,
            changes: Changes::InTheVault,
            revision: Revision(0),
        }
    }

    /// The mandate of a turn that goes on after Atlas was away: as it was last narrowed, and no
    /// wider than the setting is now.
    pub fn made_again(mut kept: Self, setting: Asking) -> Self {
        if setting == Asking::EveryWrite {
            kept.narrow(Narrowing::AskEveryWrite);
        }
        kept
    }

    /// Raises the revision when it takes something, so an answer judged before is stale.
    pub fn narrow(&mut self, by: Narrowing) {
        if self.takes(by) {
            self.revision = Revision(self.revision.0.saturating_add(1));
        }
    }

    pub const fn revision(&self) -> Revision {
        self.revision
    }

    pub(crate) const fn turn(&self) -> &TurnId {
        &self.start.turn
    }

    pub(crate) const fn started_by(&self) -> StartedBy {
        self.start.started_by
    }

    pub(crate) const fn folders(&self) -> &OpenedFolders {
        &self.start.folders
    }

    pub(crate) fn offers(&self, tool: &str) -> bool {
        self.start.tools.0.contains(tool)
    }

    pub(crate) fn is_only(&self, place: Within) -> bool {
        self.changes == Changes::Only(place)
    }

    pub(crate) fn may_change_the_vault(&self) -> Result<(), Because> {
        match self.changes {
            Changes::InTheVault | Changes::Only(Within::Organization) => Ok(()),
            Changes::Only(Within::FixWorktree) | Changes::Nowhere => Err(Because::OutsideItsPlace),
        }
    }

    /// Whether anything may change without the person, wherever it lies.
    pub(crate) const fn may_change(&self) -> Result<(), Because> {
        match (self.start.work, self.start.asking) {
            (Work::ReadOnly, _) => Err(Because::ReadOnlyTurn),
            (Work::Changes, Asking::EveryWrite) => Err(Because::AskEveryWrite),
            (Work::Changes, Asking::ByTheRule) => Ok(()),
        }
    }

    fn takes(&mut self, by: Narrowing) -> bool {
        match by {
            Narrowing::AskEveryWrite => replaces(&mut self.start.asking, Asking::EveryWrite),
            Narrowing::ReadOnly => replaces(&mut self.start.work, Work::ReadOnly),
            Narrowing::To(place) => {
                let narrower = match self.changes {
                    Changes::InTheVault => Changes::Only(place),
                    Changes::Only(held) if held == place => Changes::Only(held),
                    Changes::Only(_) | Changes::Nowhere => Changes::Nowhere,
                };
                replaces(&mut self.changes, narrower)
            }
            Narrowing::Tools(kept) => {
                let before = self.start.tools.0.len();
                self.start.tools.0.retain(|tool| kept.0.contains(tool));
                self.start.tools.0.len() < before
            }
        }
    }
}

fn replaces<T: PartialEq>(held: &mut T, by: T) -> bool {
    let changes = *held != by;
    *held = by;
    changes
}
