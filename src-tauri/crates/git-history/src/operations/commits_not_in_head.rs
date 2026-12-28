use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Count, Fetch, Fetches, Halt, Operation, Subject, Text, wire};

use crate::briefing::last_work::UnreadWork;
use crate::reads::Reads;
use crate::repository_history::LONGEST_HASH;
use crate::repository_refs::COUNTING_LIMIT;
use crate::repository_refs::not_in_head::{NotInHead, commits_not_in_head};
use granted_vault::AskedVault;

pub(crate) struct CommitsNotInHead;

#[wire(input)]
pub(crate) struct CommitsNotInHeadInput {
    pub(crate) vault_path: AskedVault,
    pub(crate) hash: Text<LONGEST_HASH>,
}

#[wire(output)]
pub(crate) enum CommitsNotInHeadRead {
    Read {
        /// `null` where Git took too long to count, and where `HEAD` has no commit yet.
        count: Option<Count>,
    },
    Unread {
        why: UnreadWork,
    },
}

impl Operation for CommitsNotInHead {
    const NAME: &'static str = "commits_not_in_head";
    const SUMMARY: &'static str = "How many commits a commit's history holds that the checked-out one does not, merges included.";
}

impl Fetch for CommitsNotInHead {
    const DEADLINE: Duration = Duration::from_secs(30);
    type Input = CommitsNotInHeadInput;
    type Output = CommitsNotInHeadRead;
    type Failure = Infallible;

    fn subject(input: &CommitsNotInHeadInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<CommitsNotInHead> for Reads {
    fn fetch(
        &self,
        input: CommitsNotInHeadInput,
        budget: &Budget,
    ) -> Result<CommitsNotInHeadRead, Halt<Infallible>> {
        let read = input.vault_path.granted().map_err(|_| ());
        let read = read.and_then(|vault| {
            commits_not_in_head(&vault, input.hash.as_str(), budget, COUNTING_LIMIT).map_err(|_| ())
        });
        budget.left()?;
        Ok(match read {
            Ok(NotInHead::Counted(count)) => CommitsNotInHeadRead::Read { count: Some(count) },
            Ok(NotInHead::Uncounted) => CommitsNotInHeadRead::Read { count: None },
            Ok(NotInHead::NoRepository) => CommitsNotInHeadRead::Unread {
                why: UnreadWork::NoHistory,
            },
            Err(()) => CommitsNotInHeadRead::Unread {
                why: UnreadWork::Unreadable,
            },
        })
    }
}
