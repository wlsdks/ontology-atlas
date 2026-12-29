use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};
use granted_vault::AskedVault;

use crate::AutoPull;
use crate::act_failure::AutoPullFailure;
use crate::state::AutoPullNow;

pub(crate) struct AutoPullRead;

#[wire(input)]
pub(crate) struct AutoPullReadInput {
    pub(crate) vault_path: AskedVault,
}

impl Operation for AutoPullRead {
    const NAME: &'static str = "auto_pull_read";
    const SUMMARY: &'static str = "Whether main is brought up to date by itself, what that waits for and the last moves it made.";
}

impl Fetch for AutoPullRead {
    const DEADLINE: Duration = Duration::from_secs(20);
    type Input = AutoPullReadInput;
    type Output = AutoPullNow;
    type Failure = AutoPullFailure;

    fn subject(input: &AutoPullReadInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<AutoPullRead> for AutoPull {
    fn fetch(
        &self,
        input: AutoPullReadInput,
        _: &Budget,
    ) -> Result<AutoPullNow, Halt<AutoPullFailure>> {
        self.read(&input.vault_path).map_err(Halt::Refused)
    }
}
