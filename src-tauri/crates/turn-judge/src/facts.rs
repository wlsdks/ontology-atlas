use actor_kit::Known;
use atlas_contract::{Why, wire};

/// Whether the turn took the copy an undo restores.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Undo {
    Ready,
    NotReady,
}

/// Whether the undo store copies the files a write touches.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Copies {
    EveryFile,
    /// At least one is not copied, or the store did not say.
    NotEvery,
}

/// Where the session's own check places the path of the request once links resolve.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Placed {
    InVault,
    /// In a dot folder of the vault.
    HiddenInVault,
    /// In the code folder connected to the vault; of a command, that it only reads there.
    CodeFolder,
    /// In the worktree of the fix this session was started for.
    FixWorktree,
    /// In another folder, or nobody can tell.
    Elsewhere,
}

/// The folder the agent was started in, beside the vault of its mandate.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AgentRuns {
    InTheVault,
    InAnotherFolder,
}

/// The concept files the turn has removed without a card.
#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TurnRemovals {
    Counted {
        so_far: u32,
    },
    /// The person allowed the rest of this turn's removals on its card.
    RestAllowed {},
}

/// Whether a run has room for one more card. A turn a person started always has.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CardSlot {
    Open,
    Full,
}

/// What the judge is told of the world, read before it is asked. A value that is only the last one
/// read counts as unknown.
#[derive(Debug, Clone, Copy)]
pub struct JudgeFacts<'a> {
    pub place: Known<Placed>,
    pub agent_runs: Known<AgentRuns>,
    pub undo: Known<Undo>,
    /// Of the files [`crate::turns_on`] names.
    pub copies: Known<Copies>,
    /// The organization document Atlas's judge found fitting for this very request, below the vault.
    pub organization_fits: Known<Option<&'a str>>,
    pub removals: Known<TurnRemovals>,
    pub card_slot: Known<CardSlot>,
}

impl JudgeFacts<'_> {
    /// Nothing has been read yet.
    pub const UNREAD: Self = Self {
        place: Known::Unknown(Why::NoSource),
        agent_runs: Known::Unknown(Why::NoSource),
        undo: Known::Unknown(Why::NoSource),
        copies: Known::Unknown(Why::NoSource),
        organization_fits: Known::Unknown(Why::NoSource),
        removals: Known::Unknown(Why::NoSource),
        card_slot: Known::Unknown(Why::NoSource),
    };
}

/// One field of [`JudgeFacts`] an answer turns on.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Fact {
    Place,
    AgentRuns,
    /// Whether the undo store copies these files.
    Copies(Vec<String>),
    OrganizationFits,
    Removals,
}

pub(crate) const fn now<T: Copy>(fact: Known<T>) -> Result<T, Why> {
    match fact {
        Known::Yes(value) => Ok(value),
        Known::AsOf(_, why) | Known::Unknown(why) => Err(why),
    }
}
