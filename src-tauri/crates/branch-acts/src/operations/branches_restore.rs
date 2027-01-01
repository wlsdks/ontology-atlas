use std::time::Duration;

use atlas_contract::{Act, List, Operation, wire};
use granted_vault::AskedVault;

use super::branches_delete::{BranchAsShown, MOST_BRANCHES};
use crate::act_failure::BranchActFailure;
use crate::deleting::restoring::BranchesRestored;
use crate::refusal::BranchActOffer;

/// `crate::deleting::restoring` performs it.
pub(crate) struct BranchesRestore;

#[wire(input)]
pub(crate) struct BranchesRestoreInput {
    pub(crate) vault_path: AskedVault,
    pub(crate) branches: List<BranchAsShown, MOST_BRANCHES>,
}

impl Operation for BranchesRestore {
    const NAME: &'static str = "branches_restore";
    const SUMMARY: &'static str =
        "Makes deleted branches again where they stood, each only while no branch has its name.";
}

impl Act for BranchesRestore {
    const DEADLINE: Duration = Duration::from_mins(2);
    type Input = BranchesRestoreInput;
    type Shown = BranchActOffer;
    type Did = BranchesRestored;
    type Failure = BranchActFailure;
}
