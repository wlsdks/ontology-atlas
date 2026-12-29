use atlas_contract::{FailureClass, FailureCode, lists_codes};
use session_reading::agent_sessions::NotEnded;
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
    NotGranted,
    /// It ran in the project's main checkout, in which no task works.
    MainCheckout,
    /// It ran with an account that is not on Atlas's list. On another one, what was said would be sent with
    /// that one's sign-in.
    OtherAccount,
    /// It ran below the top of its worktree, or its conversation is gone.
    NoConversation,
    /// The worktree is gone, or has no branch checked out.
    WorktreeGone,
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
        }
    }

    pub(super) const fn of_start(why: &Refusal) -> Self {
        match why {
            Refusal::NotGranted => Self::NotGranted,
            Refusal::BranchOpenHere { .. } => Self::MainCheckout,
            Refusal::BranchHasTask { .. } | Refusal::AlreadyStarting => Self::HasTask,
            Refusal::TooManyTerminals { .. } => Self::TooManyTerminals,
            Refusal::NoRepository
            | Refusal::NotItsCheckout
            | Refusal::BranchGone
            | Refusal::FolderGone
            | Refusal::FolderReplaced
            | Refusal::FolderUnfinished => Self::WorktreeGone,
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
            Self::NotGranted => "ended-session-not-granted",
            Self::MainCheckout => "ended-session-main-checkout",
            Self::OtherAccount => "ended-session-other-account",
            Self::NoConversation => "ended-session-no-conversation",
            Self::WorktreeGone => "ended-session-worktree-gone",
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
            Self::NotGranted | Self::MainCheckout | Self::OtherAccount => FailureClass::NotAllowed,
            Self::Runs | Self::NotTold | Self::TooManyTerminals => FailureClass::NotNow,
            Self::NotOpened => FailureClass::Outside,
        }
    }
}
