use std::time::Duration;

use atlas_contract::{Act, List, Operation, Text, wire};
use granted_vault::AskedVault;

use crate::act_failure::BranchActFailure;
use crate::deleting::BranchesDeleted;
use crate::here::LONGEST_HASH;
use crate::refusal::BranchActOffer;

/// As many as `repository_refs` lists.
pub(crate) const MOST_BRANCHES: usize = 1_000;
/// Git keeps a name as a path.
pub(crate) const LONGEST_LISTED_NAME: usize = 4_096;

/// `crate::deleting` performs it.
pub(crate) struct BranchesDelete;

#[wire(input)]
pub(crate) struct BranchesDeleteInput {
    pub(crate) vault_path: AskedVault,
    pub(crate) branches: List<BranchAsShown, MOST_BRANCHES>,
}

/// A local branch where the page showed it.
#[wire(input)]
pub(crate) struct BranchAsShown {
    pub(crate) name: Text<LONGEST_LISTED_NAME>,
    /// The full hash of its newest commit.
    pub(crate) hash: Text<LONGEST_HASH>,
}

impl Operation for BranchesDelete {
    const NAME: &'static str = "branches_delete";
    const SUMMARY: &'static str =
        "Deletes the names of local branches whose every commit the default branch has.";
}

impl Act for BranchesDelete {
    const DEADLINE: Duration = Duration::from_mins(2);
    type Input = BranchesDeleteInput;
    type Shown = BranchActOffer;
    type Did = BranchesDeleted;
    type Failure = BranchActFailure;
}
