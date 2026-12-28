use std::collections::BTreeMap;
use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Count, Fetch, Fetches, Halt, List, Operation, Subject, Text, wire};

use crate::briefing::last_work::UnreadWork;
use crate::reads::Reads;
use crate::repository_history::file_counts::changed_file_counts;
use crate::repository_history::{LONGEST_HASH, PAGE};
use granted_vault::AskedVault;

pub(crate) struct ChangedFileCounts;

#[wire(input)]
pub(crate) struct ChangedFileCountsInput {
    pub(crate) vault_path: AskedVault,
    pub(crate) commits: List<Text<LONGEST_HASH>, PAGE>,
}

#[wire(output)]
pub(crate) enum ChangedFileCountsRead {
    Read {
        /// By the commit's hash.
        files: BTreeMap<String, Count>,
    },
    Unread {
        why: UnreadWork,
    },
}

impl Operation for ChangedFileCounts {
    const NAME: &'static str = "changed_file_counts";
    const SUMMARY: &'static str =
        "How many files each of a page of commits changed against its first parent.";
}

impl Fetch for ChangedFileCounts {
    const DEADLINE: Duration = Duration::from_secs(30);
    type Input = ChangedFileCountsInput;
    type Output = ChangedFileCountsRead;
    type Failure = Infallible;

    fn subject(input: &ChangedFileCountsInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<ChangedFileCounts> for Reads {
    fn fetch(
        &self,
        input: ChangedFileCountsInput,
        budget: &Budget,
    ) -> Result<ChangedFileCountsRead, Halt<Infallible>> {
        let commits: Vec<&str> = input.commits.as_slice().iter().map(Text::as_str).collect();
        let limit = budget.left()?;
        let read = input.vault_path.granted().map_err(|_| ());
        let read = read.and_then(|vault| {
            changed_file_counts(&vault, &commits, limit).map_err(|_| ())
        });
        budget.left()?;
        Ok(match read {
            Ok(Some(files)) => ChangedFileCountsRead::Read { files },
            Ok(None) => ChangedFileCountsRead::Unread {
                why: UnreadWork::NoHistory,
            },
            Err(()) => ChangedFileCountsRead::Unread {
                why: UnreadWork::Unreadable,
            },
        })
    }
}

#[cfg(test)]
#[path = "changed_file_counts_tests.rs"]
mod tests;
