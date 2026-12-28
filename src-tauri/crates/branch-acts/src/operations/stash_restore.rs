use std::time::Duration;

use atlas_contract::{Act, Operation, Text, wire};
use granted_vault::AskedVault;

use crate::act_failure::BranchActFailure;
use crate::here::LONGEST_HASH;
use crate::stashes::StashRestored;
use crate::refusal::BranchActOffer;

/// `crate::stashes` performs it.
pub(crate) struct StashRestore;

#[wire(input)]
pub(crate) struct StashRestoreInput {
    pub(crate) vault_path: AskedVault,
    /// The full hash of its commit.
    pub(crate) stash: Text<LONGEST_HASH>,
}

impl Operation for StashRestore {
    const NAME: &'static str = "stash_restore";
    const SUMMARY: &'static str =
        "Puts a stash that was taken off the list on it again.";
}

impl Act for StashRestore {
    /// Git looks at every file of the folder.
    const DEADLINE: Duration = Duration::from_mins(2);
    type Input = StashRestoreInput;
    type Shown = BranchActOffer;
    type Did = StashRestored;
    type Failure = BranchActFailure;
}
