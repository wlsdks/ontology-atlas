use std::time::Duration;

use atlas_contract::{Fetch, Operation, wire};
use granted_vault::AskedVault;

use crate::act_failure::BranchActFailure;
use crate::stashes::recovering::FoundAside;

/// `crate::stashes::recovering` answers it. The page asks once after each start, or files that a crash
/// left away from their places would stay away until the next act.
pub(crate) struct SetAsideFound;

#[wire(input)]
pub(crate) struct SetAsideFoundInput {
    pub(crate) vault_path: AskedVault,
}

impl Operation for SetAsideFound {
    const NAME: &'static str = "set_aside_found";
    const SUMMARY: &'static str =
        "Puts back what a stash press that was cut off had set aside, and tells where it is.";
}

impl Fetch for SetAsideFound {
    const DEADLINE: Duration = Duration::from_mins(1);
    type Input = SetAsideFoundInput;
    type Output = FoundAside;
    type Failure = BranchActFailure;
}
