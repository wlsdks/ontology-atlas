use agent_steps::{NoPlan, WhyNotTaken};
use atlas_contract::{FailureClass, FailureCode, lists_codes};
use started_work::Refusal;

/// Why nothing was taken back.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum AgentChangesFailure {
    NotGranted,
    /// The folder is in no repository, or is gone.
    NoRepository,
    /// None of what was picked is kept any more.
    NotKept,
    /// An agent works in the folder at the moment.
    AgentWorks,
    /// A merge, a rebase or their like is not finished there.
    GitIsAtWork,
    /// A copy, or Git, could not be read.
    NotRead,
    /// The disk took no line of it, so no file was changed.
    NotSaved,
}

#[lists_codes]
impl FailureCode for AgentChangesFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotGranted => "agent-changes-not-granted",
            Self::NoRepository => "agent-changes-no-repository",
            Self::NotKept => "agent-changes-not-kept",
            Self::AgentWorks => "agent-changes-agent-works",
            Self::GitIsAtWork => "agent-changes-git-is-at-work",
            Self::NotRead => "agent-changes-not-read",
            Self::NotSaved => "agent-changes-not-saved",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotGranted => FailureClass::NotAllowed,
            Self::NoRepository | Self::NotKept => FailureClass::Changed,
            Self::AgentWorks | Self::GitIsAtWork => FailureClass::NotNow,
            Self::NotRead | Self::NotSaved => FailureClass::Outside,
        }
    }
}

impl AgentChangesFailure {
    pub(super) const fn of_refusal(why: &Refusal) -> Self {
        match why {
            Refusal::NotGranted => Self::NotGranted,
            _ => Self::NoRepository,
        }
    }

    pub(super) const fn of_no_plan(why: NoPlan) -> Self {
        match why {
            NoPlan::NoFolder => Self::NoRepository,
            NoPlan::NotRead => Self::NotRead,
        }
    }

    pub(super) const fn of_not_taken(why: WhyNotTaken) -> Self {
        match why {
            WhyNotTaken::NoFolder => Self::NoRepository,
            WhyNotTaken::AgentWorks => Self::AgentWorks,
            WhyNotTaken::GitIsAtWork => Self::GitIsAtWork,
            WhyNotTaken::NotKept => Self::NotSaved,
        }
    }
}
