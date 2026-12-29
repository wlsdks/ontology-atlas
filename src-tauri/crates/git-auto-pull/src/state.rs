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
    /// Origin is being asked, nothing was looked at since Atlas started, or a check that was due did not
    /// reach origin and is made again within a minute.
    Checking {
        /// How it stood before; `null` where nothing is known yet.
        before: Option<Box<AutoPullState>>,
    },
    /// Origin answered when it was last to be asked, and `main` holds what it has.
    Current,
    /// The newest move, until the page says that it was seen or `main` moves again.
    Brought {
        at: Moment,
        commits: u32,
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
        /// From the top of the repository. `null` where Atlas cannot foresee what the move would write: a
        /// file that comes passes through a filter program, as with Git LFS, or its text is not here yet.
        file: Option<String>,
        commits: u32,
    },
    Agent {
        /// Claude Code waits for the person's answer there, and does not work.
        is_waiting: bool,
        commits: u32,
    },
    /// The folder's `HEAD` moved less than two minutes ago, or a Git is at work there.
    Moment {
        commits: u32,
    },
    NoAnswer {
        /// The first ask without an answer, or with none in time.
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
    /// There is no local branch of the name of origin's default one.
    NoBranch,
    /// There is one, and it follows another branch or none.
    NotFollowing,
    /// While the switch is off: it follows origin's, of which nothing is here, as after a fetch that pruned
    /// it. The switch cannot be pressed, and nobody needs to do anything.
    NoOriginBranch,
}

/// Why a move did not happen that no rule holds back.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum AutoPullStopped {
    /// `main` is checked out in more than one worktree.
    OpenTwice { folders: Vec<String> },
    /// The worktree that has `main` checked out is not there, or its settings put its files elsewhere.
    FolderGone { folder: String },
    /// `folder` is on `branch`, which is `main` in other capitals. This disk takes both names for one, so a
    /// move of `main` would leave the files there behind. A switch to `main` there ends it.
    OtherCase { folder: String, branch: String },
    /// The act log could not be written, so nothing was moved.
    NotRecorded,
    /// Git refused the move; `said` is the first line it wrote, in English.
    GitRefused { said: Option<String> },
    /// It stopped halfway: `files`, from the top of the repository, hold origin's text or are missing, and
    /// `main` stands where it stood. They are none of the person's own edits.
    HalfWritten {
        files: Vec<String>,
        said: Option<String>,
    },
    /// This lock of Git has stood for ten minutes. Atlas deletes none.
    LockLeft { file: String },
    /// The repository's own settings name a program for the move, so it was not made.
    RepositorySettings,
    /// They name one for the fetch, so Atlas asks nothing. A fetch in a terminal still brings `main` along.
    CannotAsk,
    /// Origin or Git answered the fetch with an error that is neither the network nor the sign-in.
    OriginRefused { said: Option<String> },
    /// The longest try to fetch ran out of time.
    TooSlow,
    /// `origin` leads to another address than when the switch was pressed.
    OtherAddress,
    /// Origin's default branch is another than when it was pressed: `branch`.
    OtherBranch { branch: String },
    /// Origin no longer has the branch.
    BranchGone,
    /// The repository is a mirror: it writes origin's branches over its own, and so keeps none of origin's
    /// apart that Auto-pull could go by. It is not asked.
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
    /// When origin last answered Atlas or another program about `branch`, and about no other; `null` where
    /// nobody ever asked.
    pub(crate) asked_at: Option<Moment>,
    /// Since when this wait or stop holds, as far as Atlas saw since it started; `null` for any other state.
    pub(crate) waits_since_at: Option<Moment>,
    /// The newest first, ten at most.
    pub(crate) moves: Vec<AutoPullMove>,
}

/// A repository in which Auto-pull goes on only once a person does something.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct AutoPullNeed {
    /// Its folders on Atlas's list, each as a page spelled it.
    pub(crate) folders: Vec<String>,
    pub(crate) branch: String,
    /// `sign-in`, `stopped`, or a wait that only a person ends and that has held for long.
    pub(crate) state: AutoPullState,
    pub(crate) waits_since_at: Option<Moment>,
}

/// For whoever shows Auto-pull anywhere: a higher number says that some repository's state changed.
#[wire(output)]
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct AutoPullNewsNow {
    pub(crate) changes: u32,
    pub(crate) needs_person: Vec<AutoPullNeed>,
}
