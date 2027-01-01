pub(crate) use git_account_choose::{GitAccountChosen, LostPart};
pub(crate) use git_account_put_back::GitAccountPutBackDone;

use super::GitAccounts;

#[cfg(test)]
mod generated_types_tests;

act_door::operations! {
    pub register for GitAccounts;
    act git_account_choose::GitAccountChoose;
    act git_account_put_back::GitAccountPutBack;
    act git_account_remove::GitAccountRemove;
    act git_account_save::GitAccountSave;
    fetch git_accounts_here::GitAccountsHere;
    fetch git_accounts_kept::GitAccountsKept;
    act git_key_accept::GitKeyAccept;
}
