use std::time::Duration;

use atlas_contract::{Act, Operation, Text, wire};
use granted_vault::AskedVault;

use crate::act_failure::BranchActFailure;
use crate::here::LONGEST_HASH;
use crate::stashes::returning::StashReturned;
use crate::refusal::BranchActOffer;

/// `crate::stashes::returning` performs it.
pub(crate) struct StashReturn;

#[wire(input)]
pub(crate) struct StashReturnInput {
    pub(crate) vault_path: AskedVault,
    /// The full hash of its commit.
    pub(crate) stash: Text<LONGEST_HASH>,
}

impl Operation for StashReturn {
    const NAME: &'static str = "stash_return";
    const SUMMARY: &'static str =
        "Brings the files of one stash back, and takes it off the list once all of it is there.";
}

impl Act for StashReturn {
    /// Git looks at every file of the folder.
    const DEADLINE: Duration = Duration::from_mins(2);
    type Input = StashReturnInput;
    type Shown = BranchActOffer;
    type Did = StashReturned;
    type Failure = BranchActFailure;
}
