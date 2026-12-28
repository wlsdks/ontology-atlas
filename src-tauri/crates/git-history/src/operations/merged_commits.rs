use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};

use crate::briefing::last_work::UnreadWork;
use crate::reads::Reads;
use crate::repository_history::{GitPastCommit, LONGEST_HASH, merged_commits};
use granted_vault::AskedVault;

pub(crate) struct MergedCommits;

#[wire(input)]
pub(crate) struct MergedCommitsInput {
    pub(crate) vault_path: AskedVault,
    pub(crate) merge: Text<LONGEST_HASH>,
    pub(crate) skip: u32,
}

#[wire(output)]
pub(crate) enum MergedCommitsRead {
    Read {
        commits: Vec<GitPastCommit>,
        /// Whether there is another page.
        more: bool,
    },
    Unread {
        why: UnreadWork,
    },
}

impl Operation for MergedCommits {
    const NAME: &'static str = "merged_commits";
    const SUMMARY: &'static str = "The commits that a merge brought onto the branch, newest first, 200 at a time and without the merges among them.";
}

impl Fetch for MergedCommits {
    const DEADLINE: Duration = Duration::from_secs(30);
    type Input = MergedCommitsInput;
    type Output = MergedCommitsRead;
    type Failure = Infallible;

    fn subject(input: &MergedCommitsInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<MergedCommits> for Reads {
    fn fetch(
        &self,
        input: MergedCommitsInput,
        budget: &Budget,
    ) -> Result<MergedCommitsRead, Halt<Infallible>> {
        let limit = budget.left()?;
        let read = input.vault_path.granted().map_err(|_| ());
        let read = read.and_then(|vault| {
            merged_commits(&vault, input.merge.as_str(), input.skip, limit).map_err(|_| ())
        });
        budget.left()?;
        Ok(match read {
            Ok(Some((commits, more))) => MergedCommitsRead::Read { commits, more },
            Ok(None) => MergedCommitsRead::Unread {
                why: UnreadWork::NoHistory,
            },
            Err(()) => MergedCommitsRead::Unread {
                why: UnreadWork::Unreadable,
            },
        })
    }
}

#[cfg(test)]
#[path = "merged_commits_tests.rs"]
mod tests;
