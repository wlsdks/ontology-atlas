use crate::agent_sessions::NotEnded;
use agent_accounts::Refusal as AccountRefusal;
use atlas_contract::{FailureClass, FailureCode, lists_codes};
use started_work::Refusal;

/// Why no task goes on with the conversation. Nothing was made or opened.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum EndedSessionFailure {
    /// Atlas did not see this session since it was opened, or since its list was switched on.
    NotKnown,
    /// Its own program or another one has the conversation open.
    Runs,
    /// Whether it runs cannot be told now.
    NotTold,
    /// A Claude Code that no list tells of runs in the same folder.
    AnotherThere,
    NotGranted,
    /// It ran in the project's main checkout, which the person did not open in Atlas.
    MainCheckout,
    /// It ran with an account that is not on Atlas's list. On another one, what was said would be sent with
    /// that one's sign-in.
    OtherAccount,
    /// It ran with a key or at another provider, and no file tells which one that was.
    RanWithAKey,
    /// What opens now signs in otherwise than the session did, or the person's shell decides it.
    OtherSignIn,
    /// The session's file, or Claude Code itself, does not say by what sign-in it opens.
    SignInNotTold,
    SignedOut,
    /// It ran below the top of its worktree, or its conversation is gone.
    NoConversation,
    /// The worktree is gone, or another branch or commit is checked out in it by now.
    WorktreeGone,
    /// A rebase or a bisect is under way in the worktree, which gives it a branch when it ends.
    Unfinished,
    /// Git made no branch for the worktree.
    NoBranchMade,
    /// A task works in the worktree by now.
    HasTask,
    TooManyTerminals,
    /// Claude Code was not found, or its account cannot be opened.
    NotOpened,
}

impl EndedSessionFailure {
    pub(super) const fn of_session(why: NotEnded) -> Self {
        match why {
            NotEnded::NotKnown => Self::NotKnown,
            NotEnded::Runs => Self::Runs,
            NotEnded::NotTold => Self::NotTold,
            NotEnded::AnotherThere => Self::AnotherThere,
        }
    }

    pub(super) const fn of_account(why: &AccountRefusal) -> Self {
        match why {
            AccountRefusal::KeyUsed { .. }
            | AccountRefusal::ShellDecides
            | AccountRefusal::OtherAccount { .. }
            | AccountRefusal::SignInChanged { .. } => Self::OtherSignIn,
            AccountRefusal::NotKnown | AccountRefusal::TooOld => Self::SignInNotTold,
            AccountRefusal::NotSignedIn => Self::SignedOut,
            AccountRefusal::NotListed | AccountRefusal::FolderGone => Self::OtherAccount,
            _ => Self::NotOpened,
        }
    }

    pub(super) const fn of_start(why: &Refusal) -> Self {
        match why {
            Refusal::Account { why } => Self::of_account(why),
            Refusal::NotGranted => Self::NotGranted,
            Refusal::BranchOpenHere { .. } => Self::MainCheckout,
            Refusal::BranchHasTask { .. } | Refusal::AlreadyStarting => Self::HasTask,
            Refusal::TooManyTerminals { .. } => Self::TooManyTerminals,
            Refusal::AgentRuns => Self::Runs,
            Refusal::FolderUnfinished => Self::Unfinished,
            Refusal::NotSaved => Self::NoBranchMade,
            Refusal::NoRepository
            | Refusal::NotItsCheckout
            | Refusal::BranchGone
            | Refusal::FolderGone
            | Refusal::FolderReplaced => Self::WorktreeGone,
            _ => Self::NotOpened,
        }
    }
}

#[lists_codes]
impl FailureCode for EndedSessionFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotKnown => "ended-session-not-known",
            Self::Runs => "ended-session-runs",
            Self::NotTold => "ended-session-not-told",
            Self::AnotherThere => "ended-session-another-there",
            Self::NotGranted => "ended-session-not-granted",
            Self::MainCheckout => "ended-session-main-checkout",
            Self::OtherAccount => "ended-session-other-account",
            Self::RanWithAKey => "ended-session-ran-with-a-key",
            Self::OtherSignIn => "ended-session-other-sign-in",
            Self::SignInNotTold => "ended-session-sign-in-not-told",
            Self::SignedOut => "ended-session-signed-out",
            Self::NoConversation => "ended-session-no-conversation",
            Self::WorktreeGone => "ended-session-worktree-gone",
            Self::Unfinished => "ended-session-unfinished",
            Self::NoBranchMade => "ended-session-no-branch-made",
            Self::HasTask => "ended-session-has-task",
            Self::TooManyTerminals => "ended-session-too-many-terminals",
            Self::NotOpened => "ended-session-not-opened",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotKnown | Self::NoConversation | Self::WorktreeGone | Self::HasTask => {
                FailureClass::Changed
            }
            Self::NotGranted
            | Self::MainCheckout
            | Self::OtherAccount
            | Self::RanWithAKey
            | Self::OtherSignIn
            | Self::SignInNotTold
            | Self::SignedOut => FailureClass::NotAllowed,
            Self::Runs
            | Self::NotTold
            | Self::AnotherThere
            | Self::Unfinished
            | Self::TooManyTerminals => FailureClass::NotNow,
            Self::NoBranchMade | Self::NotOpened => FailureClass::Outside,
        }
    }
}
