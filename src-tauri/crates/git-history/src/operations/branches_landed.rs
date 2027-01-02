use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, List, Operation, Subject, Text, wire};
use granted_vault::AskedVault;

use crate::briefing::last_work::UnreadWork;
use crate::reads::Reads;
use crate::repository_history::LONGEST_HASH;
use crate::repository_refs::landed::{LandedTips, landed_tips};
use crate::repository_refs::past_default::Measured;

/// A page asks for the next ones once these are on the screen.
const MOST_AT_ONCE: usize = 16;
/// One tip takes a tenth of a second or less, and a very long file list more.
const LOOKING_LIMIT: Duration = Duration::from_secs(10);

pub(crate) struct BranchesLanded;

#[wire(input)]
pub(crate) struct BranchesLandedInput {
    pub(crate) vault_path: AskedVault,
    /// The newest commits of branches that `commits_past_default` counted as not merged.
    pub(crate) tips: List<Text<LONGEST_HASH>, MOST_AT_ONCE>,
}

#[wire(output)]
pub(crate) enum BranchesLandedRead {
    Read {
        /// `null` in a repository without a default branch.
        landed: Option<LandedTips>,
    },
    Unread {
        why: UnreadWork,
    },
}

impl Operation for BranchesLanded {
    const NAME: &'static str = "branches_landed";
    const SUMMARY: &'static str =
        "Which branches the default branch has as other commits, as a squash merge leaves them.";
}

impl Fetch for BranchesLanded {
    const DEADLINE: Duration = Duration::from_secs(30);
    type Input = BranchesLandedInput;
    type Output = BranchesLandedRead;
    type Failure = Infallible;

    fn subject(input: &BranchesLandedInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<BranchesLanded> for Reads {
    fn fetch(
        &self,
        input: BranchesLandedInput,
        budget: &Budget,
    ) -> Result<BranchesLandedRead, Halt<Infallible>> {
        let read = input.vault_path.granted().map_err(|_| ());
        let read = read.and_then(|vault| {
            let tips = input.tips.as_slice().iter().map(Text::as_str);
            landed_tips(&vault, tips, budget, LOOKING_LIMIT).map_err(|_| ())
        });
        budget.left()?;
        Ok(match read {
            Ok(Measured::FromDefault(landed)) => BranchesLandedRead::Read {
                landed: Some(landed),
            },
            Ok(Measured::NoDefaultBranch) => BranchesLandedRead::Read { landed: None },
            Ok(Measured::NoRepository) => BranchesLandedRead::Unread {
                why: UnreadWork::NoHistory,
            },
            Err(()) => BranchesLandedRead::Unread {
                why: UnreadWork::Unreadable,
            },
        })
    }
}
