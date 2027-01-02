use std::time::Duration;

use atlas_contract::{Act, Operation, Text, wire};
use granted_vault::AskedVault;

use crate::act_failure::BranchActFailure;
use crate::here::LONGEST_NAME;
use crate::refusal::BranchActOffer;
use crate::renaming::BranchRenamed;

/// `crate::renaming` performs it.
pub(crate) struct BranchRename;

#[wire(input)]
pub(crate) struct BranchRenameInput {
    pub(crate) vault_path: AskedVault,
    pub(crate) branch: Text<LONGEST_NAME>,
    /// What it is called from then on.
    pub(crate) name: Text<LONGEST_NAME>,
    /// The remote whose branch of the new name it follows again: what an earlier rename let go of.
    pub(crate) follow: Option<Text<LONGEST_NAME>>,
}

impl Operation for BranchRename {
    const NAME: &'static str = "branch_rename";
    const SUMMARY: &'static str = "Gives a local branch another name; the remote's branch of the old name stays and is no longer followed.";
}

impl Act for BranchRename {
    const DEADLINE: Duration = Duration::from_mins(1);
    type Input = BranchRenameInput;
    type Shown = BranchActOffer;
    type Did = BranchRenamed;
    type Failure = BranchActFailure;
}
