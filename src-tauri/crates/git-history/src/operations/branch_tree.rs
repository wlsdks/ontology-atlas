use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};

use crate::branch_tree::shown::{DrawnTree, branch_tree};
use crate::briefing::last_work::UnreadWork;
use crate::reads::Reads;
use granted_vault::AskedVault;

pub(crate) struct BranchTree;

#[wire(input)]
pub(crate) struct BranchTreeInput {
    pub(crate) vault_path: AskedVault,
}

#[wire(output)]
#[expect(
    clippy::large_enum_variant,
    reason = "one is made per read, and a wire type holds no Box"
)]
pub(crate) enum BranchTreeRead {
    Read { tree: DrawnTree },
    Unread { why: UnreadWork },
}

impl Operation for BranchTree {
    const NAME: &'static str = "branch_tree";
    const SUMMARY: &'static str = "The branches of the open folder's repository as twigs beside two lines, the default branch's and the checked-out one's, with the commits those show.";
}

impl Fetch for BranchTree {
    const DEADLINE: Duration = Duration::from_secs(30);
    type Input = BranchTreeInput;
    type Output = BranchTreeRead;
    type Failure = Infallible;

    fn subject(input: &BranchTreeInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<BranchTree> for Reads {
    fn fetch(
        &self,
        input: BranchTreeInput,
        budget: &Budget,
    ) -> Result<BranchTreeRead, Halt<Infallible>> {
        let read = input.vault_path.granted().map_err(|_| ());
        let read = read.and_then(|vault| branch_tree(&vault, budget).map_err(|_| ()));
        budget.left()?;
        Ok(match read {
            Ok(Some(tree)) => BranchTreeRead::Read { tree },
            Ok(None) => BranchTreeRead::Unread {
                why: UnreadWork::NoHistory,
            },
            Err(()) => BranchTreeRead::Unread {
                why: UnreadWork::Unreadable,
            },
        })
    }
}
