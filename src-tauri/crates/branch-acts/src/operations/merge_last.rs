use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};
use granted_vault::AskedVault;

use crate::BranchActs;
use crate::act_failure::BranchActFailure;
use crate::merging::undoing::{LastMerge, last_merge};

pub(crate) struct MergeLast;

#[wire(input)]
pub(crate) struct MergeLastInput {
    pub(crate) vault_path: AskedVault,
}

impl Operation for MergeLast {
    const NAME: &'static str = "merge_last";
    const SUMMARY: &'static str =
        "The merge that was the last move of the checked-out branch, and whether it can be taken back.";
}

impl Fetch for MergeLast {
    const DEADLINE: Duration = Duration::from_mins(1);
    type Input = MergeLastInput;
    type Output = LastMerge;
    type Failure = BranchActFailure;

    fn subject(input: &MergeLastInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<MergeLast> for BranchActs {
    fn fetch(
        &self,
        input: MergeLastInput,
        budget: &Budget,
    ) -> Result<LastMerge, Halt<BranchActFailure>> {
        let looked = last_merge(input.vault_path);
        budget.left()?;
        looked.map_err(Halt::Refused)
    }
}
