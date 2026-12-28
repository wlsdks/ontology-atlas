use std::time::Duration;

use atlas_contract::{Act, Operation, Text, wire};
use granted_vault::AskedVault;

use crate::act_failure::BranchActFailure;
use crate::here::{HereAsShown, LONGEST_HASH};
use crate::merging::looking::MergeFrom;
use crate::merging::{AtConflict, BranchMerged};
use crate::refusal::BranchActOffer;

/// `crate::merging` performs it.
pub(crate) struct BranchMerge;

#[wire(input)]
pub(crate) struct BranchMergeInput {
    pub(crate) vault_path: AskedVault,
    pub(crate) from: MergeFrom,
    /// Where the person saw that branch.
    pub(crate) commit: Text<LONGEST_HASH>,
    pub(crate) seen: HereAsShown,
    pub(crate) at_conflict: AtConflict,
}

impl Operation for BranchMerge {
    const NAME: &'static str = "branch_merge";
    const SUMMARY: &'static str =
        "Merges a branch into the checked-out one, as `git merge` does under the person's settings.";
}

impl Act for BranchMerge {
    /// Of the look. No clock ends the merge itself: its hooks and its signing last as long as they do.
    const DEADLINE: Duration = Duration::from_mins(2);
    type Input = BranchMergeInput;
    type Shown = BranchActOffer;
    type Did = BranchMerged;
    type Failure = BranchActFailure;
}
