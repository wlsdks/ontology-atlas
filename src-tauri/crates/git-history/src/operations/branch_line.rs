use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};

use crate::branch_tree::shown::Below;
use crate::briefing::last_work::UnreadWork;
use crate::reads::Reads;
use crate::repository_history::{GitPastCommit, LONGEST_HASH};
use granted_vault::AskedVault;

pub(crate) struct BranchLine;

#[wire(input)]
pub(crate) struct BranchLineInput {
    pub(crate) vault_path: AskedVault,
    /// The newest commit of a twig or of my line, as `branch_tree` told it last.
    pub(crate) hash: Text<LONGEST_HASH>,
    /// The rows already shown.
    pub(crate) skip: u32,
    /// How many more; never more than 200 come.
    pub(crate) take: u32,
}

#[wire(output)]
pub(crate) enum BranchLineRead {
    Read {
        commits: Vec<GitPastCommit>,
        below: Below,
    },
    /// It is no line of the last tree any more, or none was asked for yet: ask for that first.
    Moved,
    Unread {
        why: UnreadWork,
    },
}

impl Operation for BranchLine {
    const NAME: &'static str = "branch_line";
    const SUMMARY: &'static str = "The rows that a twig or the checked-out branch's line opens to, newest first and at most 200 at a time.";
}

impl Fetch for BranchLine {
    const DEADLINE: Duration = Duration::from_secs(30);
    type Input = BranchLineInput;
    type Output = BranchLineRead;
    type Failure = Infallible;

    fn subject(input: &BranchLineInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<BranchLine> for Reads {
    fn fetch(
        &self,
        input: BranchLineInput,
        budget: &Budget,
    ) -> Result<BranchLineRead, Halt<Infallible>> {
        budget.left()?;
        let read = input.vault_path.granted().map_err(|_| ());
        let read = read.and_then(|vault| {
            self.trees
                .line(&vault, input.hash.as_str(), input.skip, input.take)
                .map_err(|_| ())
        });
        budget.left()?;
        Ok(match read {
            Ok(Some((commits, below))) => BranchLineRead::Read { commits, below },
            Ok(None) => BranchLineRead::Moved,
            Err(()) => BranchLineRead::Unread {
                why: UnreadWork::Unreadable,
            },
        })
    }
}
