use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};
use granted_vault::AskedVault;

use crate::BranchActs;
use crate::act_failure::BranchActFailure;
use crate::merging::looking::{MergeFrom, MergeLooked, look};

pub(crate) struct MergeLook;

#[wire(input)]
pub(crate) struct MergeLookInput {
    pub(crate) vault_path: AskedVault,
    pub(crate) from: MergeFrom,
}

impl Operation for MergeLook {
    const NAME: &'static str = "merge_look";
    const SUMMARY: &'static str =
        "What merging a branch into the checked-out one would bring, and where it would stop.";
}

impl Fetch for MergeLook {
    const DEADLINE: Duration = Duration::from_mins(1);
    type Input = MergeLookInput;
    type Output = MergeLooked;
    type Failure = BranchActFailure;

    fn subject(input: &MergeLookInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<MergeLook> for BranchActs {
    fn fetch(
        &self,
        input: MergeLookInput,
        budget: &Budget,
    ) -> Result<MergeLooked, Halt<BranchActFailure>> {
        let looked = look(&input.vault_path, &input.from);
        budget.left()?;
        looked.map_err(Halt::Refused)
    }
}
