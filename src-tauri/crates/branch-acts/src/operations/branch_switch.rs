use std::time::Duration;

use atlas_contract::{Act, Operation, Text, wire};
use granted_vault::AskedVault;

use crate::act_failure::BranchActFailure;
use crate::here::{HereAsShown, LONGEST_NAME};
use crate::switching::{BranchSwitched, ChangesGo};
use crate::refusal::BranchActOffer;

/// `crate::switching` performs it.
pub(crate) struct BranchSwitch;

#[wire(input)]
pub(crate) struct BranchSwitchInput {
    pub(crate) vault_path: AskedVault,
    pub(crate) to: SwitchTo,
    pub(crate) changes: ChangesGo,
    pub(crate) seen: HereAsShown,
}

#[wire(input)]
pub(crate) enum SwitchTo {
    Local {
        branch: Text<LONGEST_NAME>,
    },
    /// Made here as `branch`, to follow it.
    Remote {
        remote: Text<LONGEST_NAME>,
        branch: Text<LONGEST_NAME>,
    },
}

impl Operation for BranchSwitch {
    const NAME: &'static str = "branch_switch";
    const SUMMARY: &'static str =
        "Goes to a local branch, or to one of a remote, made here under the same name.";
}

impl Act for BranchSwitch {
    /// Git looks at every file of the folder.
    const DEADLINE: Duration = Duration::from_mins(2);
    type Input = BranchSwitchInput;
    type Shown = BranchActOffer;
    type Did = BranchSwitched;
    type Failure = BranchActFailure;
}
