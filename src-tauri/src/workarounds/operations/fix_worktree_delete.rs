use std::time::Duration;

use atlas_contract::{Act, FailureClass, FailureCode, Operation, Text, lists_codes, wire};

/// `crate::workarounds::fix_worktree::deletion` performs it.
pub(crate) struct FixWorktreeDelete;

#[wire(input)]
pub(crate) struct FixWorktreeDeleteInput {
    /// `atlas/fix-…`, as the list of fixes names it.
    pub(crate) branch: Text<255>,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum FixStands {
    Whole,
    /// Atlas began to delete it and stopped on the way.
    HalfDeleted,
    /// Atlas began to write its files and stopped on the way: nobody worked in it.
    HalfStarted,
    /// It is no worktree any more, and something stands in its folder.
    LeftOver,
    /// The worktree is not where Atlas made it, and only the branch goes.
    BranchOnly,
}

/// What stands nowhere else and goes with the worktree and its branch.
#[wire(output)]
pub(crate) struct FixWorktreeLoss {
    pub(crate) stands: FixStands,
    /// Where it is, or was.
    pub(crate) worktree: String,
    /// Newest first: those no other branch, tag or remote branch holds.
    pub(crate) commits: Vec<FixCommit>,
    pub(crate) more_commits: u32,
    /// How many commits are on no branch any more, and were once checked out here.
    pub(crate) unnamed_commits: u32,
    pub(crate) uncommitted: LostPaths,
    /// What Atlas never commits from a fix, as an agent's own settings.
    pub(crate) left_out: LostPaths,
    /// What the repository tells Git to ignore; a folder ends in `/`.
    pub(crate) ignored: LostPaths,
    /// What the check of the fix changed in a worktree of its own.
    pub(crate) checked: LostPaths,
    /// How many files are gone from the worktree already, and stand in Git.
    pub(crate) deleted: u32,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct FixCommit {
    pub(crate) sha: String,
    pub(crate) subject: String,
}

#[wire(output)]
pub(crate) struct LostPaths {
    pub(crate) paths: Vec<String>,
    /// How many are not named here.
    pub(crate) more: u32,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum FixWorktreeDeleted {
    Whole,
    /// The folder went, and the branch with its commits still stands.
    BranchKept,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum FixDeleteFailure {
    NotAFix,
    OperationOpen,
    /// Its worktree stands on a commit or a branch that is not the fix's.
    HeadElsewhere,
    BranchInUse,
    HoldsRepository,
    Locked,
    InUse,
    StillChanging,
    Unreadable,
    AgentStillRunning,
    ChangedSince,
    PartlyDeleted,
    /// Something was saved in it while it was being deleted.
    NewFilesKept,
}

#[lists_codes]
impl FailureCode for FixDeleteFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotAFix => "fix-unknown",
            Self::OperationOpen => "fix-operation-open",
            Self::HeadElsewhere => "fix-head-elsewhere",
            Self::BranchInUse => "fix-branch-in-use",
            Self::HoldsRepository => "fix-holds-repository",
            Self::Locked => "fix-worktree-locked",
            Self::InUse => "fix-worktree-in-use",
            Self::StillChanging => "fix-still-changing",
            Self::Unreadable => "fix-unreadable",
            Self::AgentStillRunning => "fix-agent-still-running",
            Self::ChangedSince => "fix-changed-since",
            Self::PartlyDeleted => "fix-worktree-partly-deleted",
            Self::NewFilesKept => "fix-new-files-kept",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotAFix => FailureClass::Invalid,
            Self::ChangedSince | Self::NewFilesKept => FailureClass::Changed,
            Self::StillChanging | Self::AgentStillRunning | Self::InUse => FailureClass::NotNow,
            Self::OperationOpen
            | Self::HeadElsewhere
            | Self::BranchInUse
            | Self::HoldsRepository
            | Self::Locked
            | Self::Unreadable
            | Self::PartlyDeleted => FailureClass::Outside,
        }
    }
}

impl Operation for FixWorktreeDelete {
    const NAME: &'static str = "fix_worktree_delete";
    const SUMMARY: &'static str =
        "Deletes the worktree of a fix Atlas started, and then its branch.";
}

impl Act for FixWorktreeDelete {
    /// Every file in the worktree is looked at.
    const DEADLINE: Duration = Duration::from_mins(2);
    type Input = FixWorktreeDeleteInput;
    type Shown = FixWorktreeLoss;
    type Did = FixWorktreeDeleted;
    type Failure = FixDeleteFailure;
}
