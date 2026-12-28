use std::time::Duration;

use atlas_contract::{Act, Operation, Text, wire};
use granted_vault::AskedVault;

use crate::act_failure::BranchActFailure;
use crate::here::{HereAsShown, LONGEST_HASH, LONGEST_NAME};
use crate::refusal::BranchActOffer;
use crate::switching::{BranchSwitched, ChangesGo};

/// `crate::switching` performs it.
pub(crate) struct BranchCreate;

#[wire(input)]
pub(crate) struct BranchCreateInput {
    pub(crate) vault_path: AskedVault,
    pub(crate) name: Text<LONGEST_NAME>,
    pub(crate) start: BranchStart,
    pub(crate) seen: HereAsShown,
}

#[wire(input)]
pub(crate) enum BranchStart {
    /// No file moves, and uncommitted changes come along.
    Here {},
    At {
        /// Its full hash.
        commit: Text<LONGEST_HASH>,
        changes: ChangesGo,
    },
}

impl Operation for BranchCreate {
    const NAME: &'static str = "branch_create";
    const SUMMARY: &'static str =
        "Makes a branch from here or from another commit, and goes to it.";
}

impl Act for BranchCreate {
    /// Git looks at every file of the folder.
    const DEADLINE: Duration = Duration::from_mins(2);
    type Input = BranchCreateInput;
    type Shown = BranchActOffer;
    type Did = BranchSwitched;
    type Failure = BranchActFailure;
}
