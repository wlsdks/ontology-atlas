#![cfg_attr(
    windows,
    expect(dead_code, reason = "Windows answers `Unsupported` alone")
)]

use std::time::Duration;

use atlas_contract::{
    Act, ByteSize, FailureClass, FailureCode, Moment, Operation, lists_codes, wire,
};

use agents_at_work::asked_repository::AskedRepository;
use agents_at_work::repository_refused::RepositoryRefused;

/// Nothing on origin is removed, and nothing is forced. `crate::cleanup` performs it.
pub(crate) struct WorkStatusCleanup;

#[wire(input)]
pub(crate) struct WorkStatusCleanupInput {
    pub(crate) repository_path: AskedRepository,
}

/// The press goes through `remove` from first to last, so a step's `n` is a place in it.
#[wire(output)]
pub(crate) struct CleanupPlan {
    /// To hand to `work_status_cleanup_stop`, from now on: a removal stopped before its first target takes
    /// none. `null` in a plan that no press can follow.
    pub(crate) stop_id: Option<CleanupStopId>,
    pub(crate) base_branch: String,
    pub(crate) fetch: FetchState,
    /// When the fetch the plan was judged from ended.
    pub(crate) fetched_at: Option<Moment>,
    /// Oldest last commit first.
    pub(crate) remove: Vec<CleanupItem>,
    pub(crate) kept: Vec<CleanupKept>,
}

/// The name of one removal, from its offer until it is over.
#[wire(output)]
pub(crate) struct CleanupStopId(pub(crate) String);

#[wire(output)]
pub(crate) struct CleanupItem {
    /// `branch:<name>`, `worktree:<id>`, or `listed:<n>` for a worktree that is never a candidate.
    pub(crate) key: String,
    pub(crate) branch: Option<String>,
    pub(crate) sha: String,
    /// The worktree's folder name; `null` for a branch without one.
    pub(crate) worktree: Option<String>,
    /// The worktree's folder from the repository's top; `null` too for one outside it.
    pub(crate) place: Option<String>,
    pub(crate) last_commit_at: Option<Moment>,
    /// Nothing was committed here that the base branch then took: it goes for being unused.
    pub(crate) is_without_work: bool,
}

#[wire(output)]
pub(crate) struct CleanupKept {
    pub(crate) item: CleanupItem,
    pub(crate) reason: KeptReason,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum FetchState {
    /// `git fetch --prune origin` succeeded on this press.
    Fetched,
    /// It failed: the plan used `origin/<base>` as last fetched, which can only keep more.
    Failed,
    /// Origin was not asked: the plan used it as last fetched. A merge since then is not seen, and neither
    /// is a branch that moved there since, which a press, asking first, keeps.
    NotFetched,
    /// No `origin`: the plan used the local base branch.
    NoRemote,
}

/// Why an item stays. Each maps to one `workStatus.cleanup.kept.*` key.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum KeptReason {
    /// Neither its commits nor, among the newest commits of the base, its work were found there.
    NotSeenInBase,
    /// As a squash or a rebase on a server leaves it.
    InBaseAsOtherCommits,
    InOther {
        branch: String,
    },
    /// It has no work on its branch, and its logs name a commit that no branch or tag has.
    CommitsInLogOnly,
    Uncommitted,
    Agent,
    Terminal,
    Program,
    LiveLock,
    Files {
        paths: Vec<String>,
        more: u32,
    },
    Secret {
        paths: Vec<String>,
        more: u32,
    },
    /// Another worktree of Git's list stands inside it.
    HoldsWorktree {
        paths: Vec<String>,
        more: u32,
    },
    /// A rebase, merge, pick, revert, `am` or bisect is not finished in it, or holds the branch.
    InProgress,
    /// It has a submodule, and Git refuses to remove such a worktree.
    Submodule,
    /// Its ignored folders hold more than Atlas looks through, or one could not be read.
    Unchecked,
    /// Only the repository's own config names the filter that writes these, so Put back could not
    /// make the worktree again.
    Filtered {
        paths: Vec<String>,
        more: u32,
    },
    /// Some settings of the repository's own hold only under a condition, so putting the
    /// worktree back is no run whose programs were all looked at.
    Settings,
    OriginAhead,
    /// Atlas started this task, whose own card in Work clears it away.
    Task,
    /// Which worktrees are tasks could not all be read, so each may be one.
    TasksUnknown,
    Changed,
    GitStopped,
    /// The main checkout, which is never a candidate.
    Main,
    /// A worktree on the base branch itself.
    Base,
    /// Its head is on the base's own line, or never moved since it was made: nothing says that
    /// work was done here and merged. Within a day of its last use it stays.
    NoWork,
    /// Put back made its branch, which has not moved since.
    PutBack,
    /// Git still lists the worktree, and its folder is not there.
    FolderGone,
    /// Git's record of the worktree could not be told: no administrative id, no head, or a branch
    /// checked out in two worktrees.
    Unmatched,
}

/// The disk's free bytes stand around the change of this one target; what the press gained is the
/// last `freeAfterBytes` minus the first `freeBeforeBytes`.
#[wire(output)]
pub(crate) struct CleanupRemoved {
    pub(crate) left: CleanupLeft,
    pub(crate) free_before_bytes: Option<ByteSize>,
    pub(crate) free_after_bytes: Option<ByteSize>,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum CleanupLeft {
    Nothing,
    /// The folder went, and Git kept the branch.
    Branch,
    /// Git could not delete every file: what is left of the folder stands, and so does the branch.
    Folder,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum CleanupFailure {
    Repository(RepositoryRefused),
    /// No branch the work could have been merged into.
    NoBase,
    Gone,
    /// It is there and may no longer go.
    Changed,
    /// Git could not take the ignored files that it alone has.
    #[cfg_attr(windows, expect(dead_code, reason = "the page reads one list"))]
    FilesNotHeld,
    GitStopped,
    /// The person stopped the removal before its turn: nothing of it changed, and nothing was asked of it.
    Stopped,
    #[cfg_attr(
        not(windows),
        expect(
            dead_code,
            reason = "Windows alone answers it, and the page reads one list"
        )
    )]
    Unsupported,
}

#[lists_codes]
impl FailureCode for CleanupFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Repository(refused) => refused.code(),
            Self::NoBase => "no-base",
            Self::Gone => "cleanup-already-gone",
            Self::Changed => "cleanup-changed",
            Self::FilesNotHeld => "cleanup-files-not-held",
            Self::GitStopped => "cleanup-git-stopped",
            Self::Stopped => "cleanup-stopped",
            Self::Unsupported => "cleanup-unsupported",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Repository(refused) => refused.class(),
            Self::Gone | Self::Changed => FailureClass::Changed,
            Self::Stopped => FailureClass::NotNow,
            Self::NoBase | Self::FilesNotHeld | Self::GitStopped | Self::Unsupported => {
                FailureClass::Outside
            }
        }
    }
}

impl Operation for WorkStatusCleanup {
    const NAME: &'static str = "work_status_cleanup";
    const SUMMARY: &'static str = "Removes worktrees and local branches that origin's base holds and nothing is lost with; one without work once unused for a day; never a task's.";
}

impl Act for WorkStatusCleanup {
    /// The fetch of origin alone may take two minutes.
    const DEADLINE: Duration = Duration::from_mins(10);
    type Input = WorkStatusCleanupInput;
    type Shown = CleanupPlan;
    type Did = CleanupRemoved;
    type Failure = CleanupFailure;
}
