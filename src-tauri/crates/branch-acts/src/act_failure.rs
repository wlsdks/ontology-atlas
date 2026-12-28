use atlas_contract::{FailureClass, FailureCode, lists_codes};

use granted_vault::VaultRefused;

/// Why an act did not happen, where it is not about a file or a branch (`crate::refusal`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum BranchActFailure {
    Vault(VaultRefused),
    NoRepository,
    /// Some settings of the repository's own hold only under a condition, so nobody read what programs
    /// they would start.
    ConditionalSettings,
    FiltersUnread,
    /// Files pass through a program that only the repository names, and Git did not say which.
    RepositoryFilter,
    Late,
    NoGit,
    GitStopped,
    /// What it rests on changed since the look.
    Changed,
    /// Another press is at work on this repository, perhaps of another Atlas.
    Busy,
    /// `atlas-set-aside.lock` in Git's folder cannot be opened or locked: a link stands there, or the
    /// person may not write it.
    LockUnusable,
    /// The act log could not say which stash holds the changes, so none was put aside.
    NotRecorded,
}

impl BranchActFailure {
    /// Of the coded error that a run of Git ended with.
    pub(crate) fn of(error: &str) -> Self {
        match error.split(':').next().unwrap_or_default() {
            "git-repo-missing" => Self::NoRepository,
            "git-conditional-settings" => Self::ConditionalSettings,
            "git-filters-unread" => Self::FiltersUnread,
            "git-repository-filter" => Self::RepositoryFilter,
            "git-read-timeout" => Self::Late,
            "git-not-runnable" => Self::NoGit,
            _ => Self::GitStopped,
        }
    }
}

#[lists_codes]
impl FailureCode for BranchActFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Vault(refused) => refused.code(),
            Self::NoRepository => "git-repo-missing",
            Self::ConditionalSettings => "git-conditional-settings",
            Self::FiltersUnread => "git-filters-unread",
            Self::RepositoryFilter => "git-repository-filter",
            Self::Late => "git-read-timeout",
            Self::NoGit => "git-not-runnable",
            Self::GitStopped => "git-command-failed",
            Self::Changed => "target-changed",
            Self::Busy => "act-busy",
            Self::LockUnusable => "set-aside-lock-unusable",
            Self::NotRecorded => "cannot-record",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Vault(refused) => refused.class(),
            Self::NoRepository
            | Self::ConditionalSettings
            | Self::FiltersUnread
            | Self::RepositoryFilter
            | Self::Late
            | Self::NoGit
            | Self::GitStopped
            | Self::LockUnusable
            | Self::NotRecorded => FailureClass::Outside,
            Self::Changed => FailureClass::Superseded,
            Self::Busy => FailureClass::NotNow,
        }
    }
}
