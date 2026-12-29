use std::convert::Infallible;

use atlas_contract::{Cue, Gives, Operation, wire};
use granted_vault::AskedVault;

use crate::AutoPull;

pub(crate) struct AutoPullSeen;

#[wire(input)]
pub(crate) struct AutoPullSeenInput {
    pub(crate) vault_path: AskedVault,
}

impl Operation for AutoPullSeen {
    const NAME: &'static str = "auto_pull_seen";
    const SUMMARY: &'static str = "The person saw the newest move of main in this repository.";
}

impl Cue for AutoPullSeen {
    const NEVER_WAITS: &'static str = "it takes one mark away in memory";
    type Input = AutoPullSeenInput;
    type Failure = Infallible;
}

impl Gives<AutoPullSeen> for AutoPull {
    fn give(&self, input: AutoPullSeenInput) -> Result<(), Infallible> {
        self.standings().was_seen(input.vault_path.as_named());
        self.tell();
        Ok(())
    }
}
