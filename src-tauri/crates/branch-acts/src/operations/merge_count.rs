use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};
use granted_vault::AskedVault;

use crate::BranchActs;
use crate::act_failure::BranchActFailure;
use crate::merging::counting::{MergeCounts, counts};
use crate::merging::looking::MergeFrom;

pub(crate) struct MergeCount;

#[wire(input)]
pub(crate) struct MergeCountInput {
    pub(crate) vault_path: AskedVault,
    pub(crate) from: MergeFrom,
}

impl Operation for MergeCount {
    const NAME: &'static str = "merge_count";
    const SUMMARY: &'static str =
        "How many commits and files a branch would bring into the checked-out one, told at once.";
}

impl Fetch for MergeCount {
    const DEADLINE: Duration = Duration::from_mins(1);
    type Input = MergeCountInput;
    type Output = MergeCounts;
    type Failure = BranchActFailure;

    fn subject(input: &MergeCountInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<MergeCount> for BranchActs {
    fn fetch(
        &self,
        input: MergeCountInput,
        budget: &Budget,
    ) -> Result<MergeCounts, Halt<BranchActFailure>> {
        let looked = counts(&input.vault_path, &input.from);
        budget.left()?;
        looked.map_err(Halt::Refused)
    }
}
