use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};

use crate::briefing::last_work::UnreadWork;
use crate::reads::Reads;
use crate::repository_history::LONGEST_HASH;
use crate::repository_refs::COUNTING_LIMIT;
use crate::repository_refs::past_default::{self, Measured, RefFork};
use granted_vault::AskedVault;

pub(crate) struct ForkOfRef;

#[wire(input)]
pub(crate) struct ForkOfRefInput {
    pub(crate) vault_path: AskedVault,
    pub(crate) hash: Text<LONGEST_HASH>,
}

#[wire(output)]
pub(crate) enum ForkOfRefRead {
    Read {
        /// `null` in a repository without a default branch: the one `origin/HEAD` names, else `main`,
        /// else `master`.
        fork: Option<RefFork>,
    },
    Unread {
        why: UnreadWork,
    },
}

impl Operation for ForkOfRef {
    const NAME: &'static str = "fork_of_ref";
    const SUMMARY: &'static str =
        "Where a ref left the default branch, and how far the two are apart since.";
}

impl Fetch for ForkOfRef {
    const DEADLINE: Duration = Duration::from_secs(30);
    type Input = ForkOfRefInput;
    type Output = ForkOfRefRead;
    type Failure = Infallible;

    fn subject(input: &ForkOfRefInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<ForkOfRef> for Reads {
    fn fetch(
        &self,
        input: ForkOfRefInput,
        budget: &Budget,
    ) -> Result<ForkOfRefRead, Halt<Infallible>> {
        let read = input.vault_path.granted().map_err(|_| ());
        let read = read.and_then(|vault| {
            past_default::ref_fork(&vault, input.hash.as_str(), budget, COUNTING_LIMIT)
                .map_err(|_| ())
        });
        budget.left()?;
        Ok(match read {
            Ok(Measured::FromDefault(fork)) => ForkOfRefRead::Read { fork: Some(fork) },
            Ok(Measured::NoDefaultBranch) => ForkOfRefRead::Read { fork: None },
            Ok(Measured::NoRepository) => ForkOfRefRead::Unread {
                why: UnreadWork::NoHistory,
            },
            Err(()) => ForkOfRefRead::Unread {
                why: UnreadWork::Unreadable,
            },
        })
    }
}
