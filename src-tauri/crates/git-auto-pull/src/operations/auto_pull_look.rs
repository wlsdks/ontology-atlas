use std::convert::Infallible;

use atlas_contract::{Cue, Gives, Operation, wire};
use granted_vault::AskedVault;

use crate::AutoPull;

pub(crate) struct AutoPullLook;

#[wire(input)]
pub(crate) struct AutoPullLookInput {
    pub(crate) vault_path: AskedVault,
}

impl Operation for AutoPullLook {
    const NAME: &'static str = "auto_pull_look";
    const SUMMARY: &'static str = "The page changed this repository: Auto-pull looks at it now, without asking origin sooner.";
}

impl Cue for AutoPullLook {
    const NEVER_WAITS: &'static str = "it wakes the check, which looks";
    type Input = AutoPullLookInput;
    type Failure = Infallible;
}

impl Gives<AutoPullLook> for AutoPull {
    fn give(&self, input: AutoPullLookInput) -> Result<(), Infallible> {
        self.looks_now(input.vault_path.as_named());
        Ok(())
    }
}
