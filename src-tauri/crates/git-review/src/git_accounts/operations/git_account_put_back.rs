use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, wire};
use git_calls::running::Part;
use git_calls::turn::claims_of;
use granted_vault::AskedVault;

use crate::git_accounts::GitAccounts;
use crate::git_accounts::failure::GitAccountFailure;
use crate::git_accounts::standing::Asked;

/// Every value as it stood before the choice. It deletes no file.
pub(crate) struct GitAccountPutBack;

#[wire(input)]
pub(crate) struct GitAccountPutBackInput {
    pub(crate) vault_path: AskedVault,
    pub(crate) undo: u32,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct GitAccountPutBackDone {
    /// The settings that another program changed since, which stay as it left them.
    pub(crate) left: Vec<String>,
    /// The account that the choice put on the list for the name that stands here again.
    pub(crate) stays_listed: Option<String>,
}

impl Operation for GitAccountPutBack {
    const NAME: &'static str = "git_account_put_back";
    const SUMMARY: &'static str =
        "Puts back the account, the sign-in and the address this repository had before a choice.";
}

impl Act for GitAccountPutBack {
    type Input = GitAccountPutBackInput;
    type Shown = ();
    type Did = GitAccountPutBackDone;
    type Failure = GitAccountFailure;
}

pub(crate) struct Earlier {
    asked: Asked,
    undo: u32,
}

impl Performs<GitAccountPutBack> for GitAccounts {
    type Target = Earlier;
    /// A hash of the settings file.
    type Seen = String;

    fn offer(&self, input: GitAccountPutBackInput, _: &Budget) -> OfferOf<GitAccountPutBack, Self> {
        let asked = Asked::of(&input.vault_path).map_err(Halt::Refused)?;
        let undo = input.undo;
        let seen = self
            .look_before_putting_back(&asked, undo)
            .map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(Earlier { asked, undo }, seen)],
        })
    }

    fn look(&self, earlier: &Earlier) -> Result<String, GitAccountFailure> {
        self.look_before_putting_back(&earlier.asked, earlier.undo)
    }

    fn recorded(earlier: &Earlier, _: &String) -> Record {
        Record::default()
            .in_repository(&earlier.asked.top)
            .place("folder", &earlier.asked.top)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, Earlier, String>,
    ) -> Became<GitAccountPutBackDone, GitAccountFailure> {
        let Earlier { asked, undo } = cleared.target();
        match self.put_back(cleared.turn(), asked, *undo, cleared.seen()) {
            Ok(done) => Became::Done(done),
            Err(failure) => Became::NotDone(failure),
        }
    }

    fn claims(targets: &[(Earlier, String)]) -> Vec<Claim> {
        let of_one = |(earlier, _): &(Earlier, String)| claims_of(&earlier.asked.top, Part::Both);
        targets.iter().flat_map(of_one).collect()
    }
}
