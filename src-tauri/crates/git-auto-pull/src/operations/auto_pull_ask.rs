use std::convert::Infallible;

use atlas_contract::{Cue, Gives, Operation, wire};
use granted_vault::AskedVault;

use crate::AutoPull;

pub(crate) struct AutoPullAsk;

#[wire(input)]
pub(crate) struct AutoPullAskInput {
    pub(crate) vault_path: AskedVault,
}

impl Operation for AutoPullAsk {
    const NAME: &'static str = "auto_pull_ask";
    const SUMMARY: &'static str = "Auto-pull asks origin now, also after a refused sign-in or a fetch that failed, whatever branch is open.";
}

impl Cue for AutoPullAsk {
    const NEVER_WAITS: &'static str =
        "it forgets a pause in memory and wakes the check, which asks";
    type Input = AutoPullAskInput;
    type Failure = Infallible;
}

impl Gives<AutoPullAsk> for AutoPull {
    fn give(&self, input: AutoPullAskInput) -> Result<(), Infallible> {
        self.asks_now(input.vault_path.as_named());
        Ok(())
    }
}
