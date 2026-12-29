use atlas_contract::{FailureClass, FailureCode, lists_codes};
use granted_vault::VaultRefused;

/// Why Auto-pull was not read, switched or carried out.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum AutoPullFailure {
    Vault(VaultRefused),
    NoRepository,
    GitStopped,
    /// There is no origin.
    NoOrigin,
    /// No local branch follows origin's default one.
    NoBranch,
    /// The file that keeps the switch could not be written, or is a newer Atlas's.
    NotKept,
    /// It is off, a rule holds `main` back, or there is nothing to bring in.
    NothingToMove,
}

#[lists_codes]
impl FailureCode for AutoPullFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Vault(refused) => refused.code(),
            Self::NoRepository => "git-repo-missing",
            Self::GitStopped => "git-command-failed",
            Self::NoOrigin => "auto-pull-no-origin",
            Self::NoBranch => "auto-pull-no-branch",
            Self::NotKept => "auto-pull-not-kept",
            Self::NothingToMove => "auto-pull-nothing-to-move",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Vault(refused) => refused.class(),
            Self::NothingToMove => FailureClass::NotNow,
            Self::NoRepository
            | Self::GitStopped
            | Self::NoOrigin
            | Self::NoBranch
            | Self::NotKept => FailureClass::Outside,
        }
    }
}
