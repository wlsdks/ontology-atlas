use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};

use crate::briefing::last_work::UnreadWork;
use crate::reads::Reads;

use crate::repository_refs::COUNTING_LIMIT;
use crate::repository_refs::past_default::{self, Measured, PastDefault};
use granted_vault::AskedVault;

pub(crate) struct CommitsPastDefault;

#[wire(input)]
pub(crate) struct CommitsPastDefaultInput {
    pub(crate) vault_path: AskedVault,
}

#[wire(output)]
pub(crate) enum CommitsPastDefaultRead {
    Read {
        /// `null` in a repository without a default branch: the one `origin/HEAD` names, else `main`,
        /// else `master`.
        past: Option<PastDefault>,
    },
    Unread {
        why: UnreadWork,
    },
}

impl Operation for CommitsPastDefault {
    const NAME: &'static str = "commits_past_default";
    const SUMMARY: &'static str = "How many commits each local branch holds that the default branch does not, along first parents.";
}

impl Fetch for CommitsPastDefault {
    const DEADLINE: Duration = Duration::from_secs(30);
    type Input = CommitsPastDefaultInput;
    type Output = CommitsPastDefaultRead;
    type Failure = Infallible;

    fn subject(input: &CommitsPastDefaultInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<CommitsPastDefault> for Reads {
    fn fetch(
        &self,
        input: CommitsPastDefaultInput,
        budget: &Budget,
    ) -> Result<CommitsPastDefaultRead, Halt<Infallible>> {
        let read = input.vault_path.granted().map_err(|_| ());
        let read = read.and_then(|vault| {
            past_default::commits_past_default(&vault, budget, COUNTING_LIMIT).map_err(|_| ())
        });
        budget.left()?;
        Ok(match read {
            Ok(Measured::FromDefault(past)) => CommitsPastDefaultRead::Read { past: Some(past) },
            Ok(Measured::NoDefaultBranch) => CommitsPastDefaultRead::Read { past: None },
            Ok(Measured::NoRepository) => CommitsPastDefaultRead::Unread {
                why: UnreadWork::NoHistory,
            },
            Err(()) => CommitsPastDefaultRead::Unread {
                why: UnreadWork::Unreadable,
            },
        })
    }
}
