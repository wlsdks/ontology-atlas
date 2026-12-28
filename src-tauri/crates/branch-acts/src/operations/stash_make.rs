use std::time::Duration;

use atlas_contract::{Act, Operation, Text, wire};
use granted_vault::AskedVault;

use crate::act_failure::BranchActFailure;
use crate::stashes::StashMade;
use crate::refusal::BranchActOffer;

/// `crate::stashes` performs it.
pub(crate) struct StashMake;

const LONGEST_MESSAGE: usize = 1000;

#[wire(input)]
pub(crate) struct StashMakeInput {
    pub(crate) vault_path: AskedVault,
    /// The name of the stash; `null` for the one Git gives it, after its branch and commit.
    pub(crate) message: Option<Text<LONGEST_MESSAGE>>,
}

impl Operation for StashMake {
    const NAME: &'static str = "stash_make";
    const SUMMARY: &'static str =
        "Puts changed and new files aside in a stash, ignored ones not.";
}

impl Act for StashMake {
    /// Git looks at every file of the folder.
    const DEADLINE: Duration = Duration::from_mins(2);
    type Input = StashMakeInput;
    type Shown = BranchActOffer;
    type Did = StashMade;
    type Failure = BranchActFailure;
}
