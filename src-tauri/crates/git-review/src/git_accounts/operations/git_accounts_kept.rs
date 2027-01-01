use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, wire};

use crate::git_accounts::GitAccounts;
use crate::git_accounts::account::{GitAccount, GitAccountRow};
use crate::git_accounts::failure::GitAccountFailure;
use crate::git_accounts::standing::DefaultAccount;

pub(crate) struct GitAccountsKept;

#[wire(input)]
pub(crate) struct GitAccountsKeptInput {}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct GitAccountList {
    /// `null` where Git has no name or no email on this computer.
    pub(crate) default_account: Option<DefaultAccount>,
    pub(crate) accounts: Vec<GitAccountRow>,
}

impl Operation for GitAccountsKept {
    const NAME: &'static str = "git_accounts_kept";
    const SUMMARY: &'static str =
        "The Git accounts registered on this computer, and the name and email Git has for it.";
}

impl Fetch for GitAccountsKept {
    const DEADLINE: Duration = Duration::from_secs(20);
    type Input = GitAccountsKeptInput;
    type Output = GitAccountList;
    type Failure = GitAccountFailure;
}

impl Fetches<GitAccountsKept> for GitAccounts {
    fn fetch(
        &self,
        _: GitAccountsKeptInput,
        _: &Budget,
    ) -> Result<GitAccountList, Halt<GitAccountFailure>> {
        let kept = self.0.file.read().map_err(Halt::Refused)?;
        Ok(GitAccountList {
            default_account: self.default_of_this_computer(),
            accounts: kept.accounts.iter().map(GitAccount::row).collect(),
        })
    }
}
