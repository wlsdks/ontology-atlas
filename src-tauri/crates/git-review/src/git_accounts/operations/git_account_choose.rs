use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, Text, wire};
use git_calls::running::Part;
use git_calls::turn::claims_of;
use granted_vault::AskedVault;
use uuid::Uuid;

use crate::git_accounts::GitAccounts;
use crate::git_accounts::account::LONGEST_PATH;
use crate::git_accounts::choosing::{Choosing, SeenSettings, Wanted};
use crate::git_accounts::failure::GitAccountFailure;
use crate::git_accounts::standing::Asked;

/// Writes to the repository's own settings file and to no other file of Git's.
pub(crate) struct GitAccountChoose;

#[wire(input)]
pub(crate) struct GitAccountChooseInput {
    pub(crate) vault_path: AskedVault,
    pub(crate) account: AccountWanted,
    /// The SSH address of `origin`, where a key needs it and Atlas does not know the host.
    pub(crate) address: Option<Text<LONGEST_PATH>>,
}

#[wire(input)]
pub(crate) enum AccountWanted {
    ThisComputers {},
    Listed { id: Text<64> },
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct GitAccountChosen {
    /// What `git_account_put_back` takes, until Atlas closes.
    pub(crate) undo: u32,
    /// The account of the list that has the name and email the repository had of its own.
    pub(crate) earlier_name: Option<String>,
    /// What the repository had of its own and only `undo` brings back.
    pub(crate) only_by_undo: Option<LostPart>,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum LostPart {
    Name,
    SignIn,
    NameAndSignIn,
}

impl LostPart {
    pub(crate) fn of(loses_name: bool, loses_sign_in: bool) -> Option<Self> {
        match (loses_name, loses_sign_in) {
            (true, true) => Some(Self::NameAndSignIn),
            (true, false) => Some(Self::Name),
            (false, true) => Some(Self::SignIn),
            (false, false) => None,
        }
    }
}

impl Operation for GitAccountChoose {
    const NAME: &'static str = "git_account_choose";
    const SUMMARY: &'static str = "Has this repository commit under one Git account and try its sign-in first, or this computer's.";
}

impl Act for GitAccountChoose {
    type Input = GitAccountChooseInput;
    type Shown = ();
    type Did = GitAccountChosen;
    type Failure = GitAccountFailure;
}

impl Performs<GitAccountChoose> for GitAccounts {
    type Target = Choosing;
    type Seen = SeenSettings;

    fn offer(&self, input: GitAccountChooseInput, _: &Budget) -> OfferOf<GitAccountChoose, Self> {
        let wanted = match &input.account {
            AccountWanted::ThisComputers {} => Wanted::Default,
            AccountWanted::Listed { id } => Uuid::parse_str(id.as_str())
                .map(Wanted::Account)
                .map_err(|_| Halt::Refused(GitAccountFailure::NotListed))?,
        };
        let choosing = Choosing {
            asked: Asked::of(&input.vault_path).map_err(Halt::Refused)?,
            wanted,
            typed_address: input.address.map(|typed| typed.as_str().to_string()),
        };
        let seen = self.look_before(&choosing).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(choosing, seen)],
        })
    }

    fn look(&self, choosing: &Choosing) -> Result<SeenSettings, GitAccountFailure> {
        self.look_before(choosing)
    }

    fn recorded(choosing: &Choosing, seen: &SeenSettings) -> Record {
        let line = Record::default()
            .in_repository(&choosing.asked.top)
            .place("folder", &choosing.asked.top);
        let line = match choosing.wanted {
            Wanted::Default => line,
            Wanted::Account(id) => line.name("account", &id.to_string()),
        };
        line.number("moves-origin", seen.moves_origin().into())
            .number("keeps-earlier-name", seen.keeps_a_name().into())
    }

    fn perform(
        &self,
        cleared: Cleared<'_, Choosing, SeenSettings>,
    ) -> Became<GitAccountChosen, GitAccountFailure> {
        match self.choose(cleared.turn(), cleared.target(), cleared.seen()) {
            Ok(chosen) => Became::Done(chosen),
            Err(failure) => Became::NotDone(failure),
        }
    }

    fn claims(targets: &[(Choosing, SeenSettings)]) -> Vec<Claim> {
        let of_one =
            |(choosing, _): &(Choosing, SeenSettings)| claims_of(&choosing.asked.top, Part::Both);
        targets.iter().flat_map(of_one).collect()
    }
}
