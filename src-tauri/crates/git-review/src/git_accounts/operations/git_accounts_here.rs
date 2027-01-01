use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};
use granted_vault::AskedVault;

use crate::git_accounts::GitAccounts;
use crate::git_accounts::failure::GitAccountFailure;
use crate::git_accounts::standing::GitAccountsNow;

pub(crate) struct GitAccountsHere;

#[wire(input)]
pub(crate) struct GitAccountsHereInput {
    pub(crate) vault_path: AskedVault,
}

impl Operation for GitAccountsHere {
    const NAME: &'static str = "git_accounts_here";
    const SUMMARY: &'static str =
        "Which Git account this repository has, and what choosing each other one would write.";
}

impl Fetch for GitAccountsHere {
    const DEADLINE: Duration = Duration::from_secs(20);
    type Input = GitAccountsHereInput;
    type Output = GitAccountsNow;
    type Failure = GitAccountFailure;

    fn subject(input: &GitAccountsHereInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<GitAccountsHere> for GitAccounts {
    fn fetch(
        &self,
        input: GitAccountsHereInput,
        _: &Budget,
    ) -> Result<GitAccountsNow, Halt<GitAccountFailure>> {
        self.read_here(&input.vault_path).map_err(Halt::Refused)
    }
}
