use std::time::Duration;

use atlas_contract::{Act, Operation, Text, wire};
use granted_vault::AskedVault;

use crate::act_failure::BranchActFailure;
use crate::here::{LONGEST_HASH, LONGEST_NAME};
use crate::merging::undoing::MergeUndone;
use crate::refusal::BranchActOffer;

/// `crate::merging::undoing` performs it. The offer alone says whether there is a way back now.
pub(crate) struct MergeUndo;

#[wire(input)]
pub(crate) struct MergeUndoInput {
    pub(crate) vault_path: AskedVault,
    /// The branch that was merged into.
    pub(crate) branch: Text<LONGEST_NAME>,
    /// Where the merge found it, and where it left it.
    pub(crate) before: Text<LONGEST_HASH>,
    pub(crate) commit: Text<LONGEST_HASH>,
}

impl Operation for MergeUndo {
    const NAME: &'static str = "merge_undo";
    const SUMMARY: &'static str =
        "Takes the checked-out branch back to where the merge that was its last move found it.";
}

impl Act for MergeUndo {
    const DEADLINE: Duration = Duration::from_mins(2);
    type Input = MergeUndoInput;
    type Shown = BranchActOffer;
    type Did = MergeUndone;
    type Failure = BranchActFailure;
}
