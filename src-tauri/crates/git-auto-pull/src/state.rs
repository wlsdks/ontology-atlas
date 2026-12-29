//! What the page is told of Auto-pull in one repository.

use atlas_contract::{Moment, wire};

use crate::rules::UnfinishedAct;

/// How it stands with bringing new commits of origin's `main` into `main`. `commits` counts what origin's
/// has and `main` lacks.
#[expect(
    clippy::use_self,
    reason = "`#[wire]` reads no field of the type `Self`"
)]
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum AutoPullState {
    Off,
    /// Origin is being asked, or nothing was looked at since Atlas started.
    Checking {
        /// How it stood before; `null` where nothing is known yet.
        before: Option<Box<AutoPullState>>,
    },
    Current {
        /// When origin was last asked, by Atlas or another program; `null` where nobody ever did.
        asked_at: Option<Moment>,
    },
    /// The newest move, until the page says that it was seen or `main` moves again.
    Brought {
        at: Moment,
        commits: u32,
        asked_at: Option<Moment>,
    },
    Unfinished {
        act: UnfinishedAct,
        commits: u32,
    },
    /// `main` has commits of its own.
    Unsent {
        own: u32,
        commits: u32,
    },
    Files {
        files: u32,
        commits: u32,
    },
    InWay {
        /// From the top of the repository. `null` where Atlas cannot foresee what the move would write.
        file: Option<String>,
        commits: u32,
    },
    /// Claude Code works there or waits for an answer.
    Agent {
        commits: u32,
    },
    /// The folder's `HEAD` moved less than two minutes ago, or a Git is at work there.
    Moment {
        commits: u32,
    },
    NoAnswer {
        /// The first ask without an answer.
        since_at: Moment,
    },
    SignIn {
        /// When origin refused the sign-in, from which on it is not asked.
        since_at: Moment,
    },
    Stopped {
        because: AutoPullStopped,
        /// `0` where origin is what could not be asked.
        commits: u32,
    },
    NoOrigin,
    /// No local branch of origin's default name follows it.
    NoBranch,
}

/// Why a move did not happen that no rule holds back.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum AutoPullStopped {
    /// `main` is checked out in more than one worktree.
    OpenTwice { folders: Vec<String> },
    /// The worktree that has `main` checked out is not there.
    FolderGone { folder: String },
    /// The act log could not be written, so nothing was moved.
    NotRecorded,
    /// Git refused the move; `said` is the first line it wrote, in English.
    GitRefused { said: Option<String> },
    /// The repository's own settings name a program for this run, or a condition nobody read.
    RepositorySettings,
    /// What origin sends would land on local branches, as in a mirror, so it is not asked.
    WritesOverBranches,
    /// Git did not say how the repository stands, three times in a row.
    Unread,
}

/// Where `main` is checked out.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum MainPlace {
    /// In the folder the page shows.
    Here,
    Elsewhere {
        folder: String,
    },
    Nowhere,
}

/// One move of `main` that Atlas made by itself.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct AutoPullMove {
    pub(crate) at: Moment,
    /// The commit `main` was on.
    pub(crate) before: String,
    pub(crate) after: String,
    pub(crate) commits: u32,
    /// The subject of `after`, the newest commit it brought; `null` where that commit is gone.
    pub(crate) title: Option<String>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct AutoPullNow {
    pub(crate) is_on: bool,
    /// The default branch; `null` where the repository has none.
    pub(crate) branch: Option<String>,
    /// `null` without a local `main` that follows origin.
    pub(crate) place: Option<MainPlace>,
    pub(crate) state: AutoPullState,
    /// The newest first, ten at most.
    pub(crate) moves: Vec<AutoPullMove>,
}

/// A repository in which Auto-pull goes on only once a person does something.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct AutoPullNeed {
    /// The folder of the repository that Atlas has on its list.
    pub(crate) folder: String,
    pub(crate) branch: String,
    /// `sign-in` or `stopped`.
    pub(crate) state: AutoPullState,
}

/// For whoever shows Auto-pull anywhere: a higher number says that some repository's state changed.
#[wire(output)]
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct AutoPullNewsNow {
    pub(crate) changes: u32,
    pub(crate) needs_person: Vec<AutoPullNeed>,
}
