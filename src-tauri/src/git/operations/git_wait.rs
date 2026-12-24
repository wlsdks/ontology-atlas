use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};

use crate::git::reads::Reads;
use crate::git::repository_commit::running::{Wait, wait_around};
use crate::vault::AskedVault;

pub(crate) struct GitWait;

#[wire(input)]
pub(crate) struct GitWaitInput {
    pub(crate) vault_path: AskedVault,
}

impl Operation for GitWait {
    const NAME: &'static str = "git_wait";
    const SUMMARY: &'static str =
        "What of the repository around the open folder waits for its turn to change it, and what has the turn.";
}

impl Fetch for GitWait {
    const DEADLINE: Duration = Duration::from_secs(2);
    type Input = GitWaitInput;
    type Output = Wait;
    type Failure = Infallible;

    fn subject(input: &GitWaitInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<GitWait> for Reads {
    fn fetch(&self, input: GitWaitInput, _budget: &Budget) -> Result<Wait, Halt<Infallible>> {
        let vault = input.vault_path.granted();
        Ok(vault.map_or(Wait::NONE, |vault| wait_around(&vault)))
    }
}
