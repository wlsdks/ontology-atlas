#![cfg_attr(
    windows,
    expect(dead_code, reason = "Windows answers `Unsupported` alone")
)]

use std::time::Duration;

use atlas_contract::{Act, FailureClass, FailureCode, Operation, Text, lists_codes, wire};

use agents_at_work::repository_refused::RepositoryRefused;

/// It works from memory: what an earlier start of Atlas removed is in the act log alone.
/// `crate::cleanup` performs it.
pub(crate) struct WorkStatusCleanupPutBack;

#[wire(input)]
pub(crate) struct WorkStatusCleanupPutBackInput {
    /// The offer the removal was pressed on.
    pub(crate) removal: Text<36>,
}

#[wire(output)]
pub(crate) struct CleanupPutBack {
    /// The removal's item keys in the order they are made again: the last removed comes first.
    pub(crate) keys: Vec<String>,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum CleanupRestored {
    Whole,
    /// The branch is back and its folder is not: something of that name exists.
    FolderTaken,
    /// The branch is back, and Git did not make its folder again.
    FolderStopped,
    /// All of it is back but the branch's own settings, such as what it follows.
    SettingsStopped,
    /// Its folder is back without the files that Git ignores and it alone had. Git holds them still.
    FilesHeld,
    /// Nothing had been removed of it.
    StillStands,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum CleanupPutBackFailure {
    Repository(RepositoryRefused),
    NothingHeld,
    BranchTaken,
    FolderTaken,
    GitStopped,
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
impl FailureCode for CleanupPutBackFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Repository(refused) => refused.code(),
            Self::NothingHeld => "cleanup-nothing-to-put-back",
            Self::BranchTaken => "cleanup-branch-taken",
            Self::FolderTaken => "cleanup-folder-taken",
            Self::GitStopped => "cleanup-git-stopped",
            Self::Unsupported => "cleanup-unsupported",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Repository(refused) => refused.class(),
            Self::NothingHeld | Self::BranchTaken | Self::FolderTaken => FailureClass::Changed,
            Self::GitStopped | Self::Unsupported => FailureClass::Outside,
        }
    }
}

impl Operation for WorkStatusCleanupPutBack {
    const NAME: &'static str = "work_status_cleanup_put_back";
    const SUMMARY: &'static str =
        "Makes the branches and worktrees again that one press of the cleanup removed.";
}

impl Act for WorkStatusCleanupPutBack {
    /// Three short questions to Git for each target.
    const DEADLINE: Duration = Duration::from_mins(2);
    type Input = WorkStatusCleanupPutBackInput;
    type Shown = CleanupPutBack;
    type Did = CleanupRestored;
    type Failure = CleanupPutBackFailure;
}
