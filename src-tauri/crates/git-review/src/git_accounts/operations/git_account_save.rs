use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, wire};
use uuid::Uuid;

use crate::git_accounts::GitAccounts;
use crate::git_accounts::account::{GitAccount, GitAccountId, GitAccountTyped};
use crate::git_accounts::failure::GitAccountFailure;
use crate::git_accounts::kept::{Damaged, MOST_ACCOUNTS};

/// It changes the list alone. A repository keeps its lines until the account is chosen there again.
pub(crate) struct GitAccountSave;

#[wire(input)]
pub(crate) struct GitAccountSaveInput {
    pub(crate) account: GitAccountTyped,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct GitAccountSaved {
    pub(crate) id: GitAccountId,
}

impl Operation for GitAccountSave {
    const NAME: &'static str = "git_account_save";
    const SUMMARY: &'static str = "Adds a Git account to this computer's list, or changes one of it, and leaves every repository as it is.";
}

impl Act for GitAccountSave {
    type Input = GitAccountSaveInput;
    type Shown = ();
    type Did = GitAccountSaved;
    type Failure = GitAccountFailure;
}

pub(crate) struct Saving {
    account: GitAccount,
    is_new: bool,
}

impl GitAccounts {
    fn listed(&self, id: Uuid) -> Result<Option<GitAccount>, GitAccountFailure> {
        match self.0.file.read() {
            Ok(kept) => Ok(kept.account(id).cloned()),
            // The first account that is added begins a new list.
            Err(GitAccountFailure::ListDamaged) => Ok(None),
            Err(failure) => Err(failure),
        }
    }
}

impl Performs<GitAccountSave> for GitAccounts {
    type Target = Saving;
    type Seen = Option<GitAccount>;

    fn offer(&self, input: GitAccountSaveInput, _: &Budget) -> OfferOf<GitAccountSave, Self> {
        let typed = input.account;
        let id = match &typed.id {
            Some(id) => Uuid::parse_str(id.as_str())
                .map_err(|_| Halt::Refused(GitAccountFailure::NotListed))?,
            None => Uuid::new_v4(),
        };
        let saving = Saving {
            account: GitAccount::of(id, &typed).map_err(Halt::Refused)?,
            is_new: typed.id.is_none(),
        };
        let seen = self.listed(id).map_err(Halt::Refused)?;
        if seen.is_none() && !saving.is_new {
            return Err(Halt::Refused(GitAccountFailure::NotListed));
        }
        Ok(Offered {
            shown: (),
            targets: vec![(saving, seen)],
        })
    }

    fn look(&self, saving: &Saving) -> Result<Option<GitAccount>, GitAccountFailure> {
        self.listed(saving.account.id)
    }

    fn recorded(saving: &Saving, _: &Option<GitAccount>) -> Record {
        Record::default()
            .name("account", &saving.account.id.to_string())
            .name("name", &saving.account.label)
            .number("new", saving.is_new.into())
    }

    fn perform(
        &self,
        cleared: Cleared<'_, Saving, Option<GitAccount>>,
    ) -> Became<GitAccountSaved, GitAccountFailure> {
        let Saving { account, is_new } = cleared.target();
        let damaged = if *is_new {
            Damaged::BeginsAnew
        } else {
            Damaged::Stops
        };
        let saved = self.0.file.change(damaged, |kept| {
            let is_full = kept.accounts.len() >= MOST_ACCOUNTS;
            let mut listed = kept.accounts.iter_mut();
            match listed.find(|one| one.id == account.id) {
                Some(listed) => {
                    let later = std::mem::take(&mut listed.later);
                    *listed = GitAccount {
                        later,
                        ..account.clone()
                    };
                }
                None if !is_new => return Err(GitAccountFailure::NotListed),
                None if is_full => return Err(GitAccountFailure::TooMany),
                None => kept.accounts.push(account.clone()),
            }
            Ok(())
        });
        match saved {
            Ok(()) => Became::Done(GitAccountSaved {
                id: GitAccountId::of(account.id),
            }),
            Err(failure) => Became::NotDone(failure),
        }
    }
}
