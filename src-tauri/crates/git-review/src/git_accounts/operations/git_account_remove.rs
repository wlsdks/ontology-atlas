use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, Text, wire};
use uuid::Uuid;

use crate::git_accounts::GitAccounts;
use crate::git_accounts::account::GitAccount;
use crate::git_accounts::failure::GitAccountFailure;
use crate::git_accounts::kept::Damaged;

/// It changes no repository: each keeps its lines and goes on working.
pub(crate) struct GitAccountRemove;

#[wire(input)]
pub(crate) struct GitAccountRemoveInput {
    pub(crate) id: Text<64>,
}

impl Operation for GitAccountRemove {
    const NAME: &'static str = "git_account_remove";
    const SUMMARY: &'static str =
        "Takes a Git account off this computer's list, and leaves every repository as it is.";
}

impl Act for GitAccountRemove {
    type Input = GitAccountRemoveInput;
    type Shown = ();
    type Did = ();
    type Failure = GitAccountFailure;
}

impl GitAccounts {
    fn to_remove(&self, id: Uuid) -> Result<GitAccount, GitAccountFailure> {
        let kept = self.0.file.read()?;
        kept.account(id)
            .cloned()
            .ok_or(GitAccountFailure::NotListed)
    }
}

impl Performs<GitAccountRemove> for GitAccounts {
    type Target = Uuid;
    type Seen = GitAccount;

    fn offer(&self, input: GitAccountRemoveInput, _: &Budget) -> OfferOf<GitAccountRemove, Self> {
        let id = Uuid::parse_str(input.id.as_str())
            .map_err(|_| Halt::Refused(GitAccountFailure::NotListed))?;
        let seen = self.to_remove(id).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(id, seen)],
        })
    }

    fn look(&self, id: &Uuid) -> Result<GitAccount, GitAccountFailure> {
        self.to_remove(*id)
    }

    fn recorded(id: &Uuid, account: &GitAccount) -> Record {
        Record::default()
            .name("account", &id.to_string())
            .name("name", &account.label)
    }

    fn perform(&self, cleared: Cleared<'_, Uuid, GitAccount>) -> Became<(), GitAccountFailure> {
        let id = *cleared.target();
        let removed = self.0.file.change(Damaged::Stops, |kept| {
            kept.accounts.retain(|account| account.id != id);
            Ok(())
        });
        match removed {
            Ok(()) => Became::Done(()),
            Err(failure) => Became::NotDone(failure),
        }
    }
}
