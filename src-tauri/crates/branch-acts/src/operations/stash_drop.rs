use std::time::Duration;

use atlas_contract::{Act, Operation, Text, wire};
use granted_vault::AskedVault;

use crate::act_failure::BranchActFailure;
use crate::here::LONGEST_HASH;
use crate::stashes::StashDropped;
use crate::refusal::BranchActOffer;

/// `crate::stashes` performs it.
pub(crate) struct StashDrop;

#[wire(input)]
pub(crate) struct StashDropInput {
    pub(crate) vault_path: AskedVault,
    /// The full hash of its commit.
    pub(crate) stash: Text<LONGEST_HASH>,
}

impl Operation for StashDrop {
    const NAME: &'static str = "stash_drop";
    const SUMMARY: &'static str =
        "Takes one stash off the list; its commit can be stored again.";
}

impl Act for StashDrop {
    /// Git looks at every file of the folder.
    const DEADLINE: Duration = Duration::from_mins(2);
    type Input = StashDropInput;
    type Shown = BranchActOffer;
    type Did = StashDropped;
    type Failure = BranchActFailure;
}
