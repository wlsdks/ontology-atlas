use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, Text, wire};
use git_calls::accepted_keys;
use git_calls::key_command::KeyPath;
use git_calls::runner::{named_programs, only_key, refused_programs};
use git_calls::running::Part;
use git_calls::turn::claims_of;
use granted_vault::AskedVault;

use crate::git_accounts::GitAccounts;
use crate::git_accounts::account::LONGEST_PATH;
use crate::git_accounts::failure::GitAccountFailure;
use crate::git_accounts::standing::Asked;

/// The repository named this key itself. It writes nothing to the repository.
pub(crate) struct GitKeyAccept;

#[wire(input)]
pub(crate) struct GitKeyAcceptInput {
    pub(crate) vault_path: AskedVault,
    /// The key the person saw.
    pub(crate) key: Text<LONGEST_PATH>,
}

impl Operation for GitKeyAccept {
    const NAME: &'static str = "git_key_accept";
    const SUMMARY: &'static str = "Lets Push, Pull and Fetch offer the key this repository names, while it names that key alone.";
}

impl Act for GitKeyAccept {
    type Input = GitKeyAcceptInput;
    type Shown = ();
    type Did = ();
    type Failure = GitAccountFailure;
}

pub(crate) struct Accepting {
    asked: Asked,
    key: String,
}

/// The one key the repository names, where it is the one the person saw and nothing inside it is
/// refused.
fn named(accepting: &Accepting) -> Result<String, GitAccountFailure> {
    let named = named_programs(&accepting.asked.top, &["fetch"]);
    let named = named.map_err(|error| GitAccountFailure::of_git(&error))?;
    let refused = refused_programs(&accepting.asked.top, &["fetch"]);
    let refused = refused.map_err(|error| GitAccountFailure::of_git(&error))?;
    if refused.iter().any(|program| program.inside.is_some()) {
        return Err(GitAccountFailure::NotThisKey);
    }
    let key = only_key(&named).filter(|key| key.as_str() == accepting.key);
    let key = key.ok_or(GitAccountFailure::NotThisKey)?;
    GitAccountFailure::check_key(&key)?;
    Ok(key.command())
}

impl Performs<GitKeyAccept> for GitAccounts {
    type Target = Accepting;
    type Seen = String;

    fn offer(&self, input: GitKeyAcceptInput, _: &Budget) -> OfferOf<GitKeyAccept, Self> {
        let accepting = Accepting {
            asked: Asked::of(&input.vault_path).map_err(Halt::Refused)?,
            key: input.key.as_str().to_string(),
        };
        let seen = named(&accepting).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(accepting, seen)],
        })
    }

    fn look(&self, accepting: &Accepting) -> Result<String, GitAccountFailure> {
        named(accepting)
    }

    fn recorded(accepting: &Accepting, _: &String) -> Record {
        Record::default()
            .in_repository(&accepting.asked.top)
            .place("folder", &accepting.asked.top)
            .place("key", accepting.key.as_ref())
    }

    fn perform(&self, cleared: Cleared<'_, Accepting, String>) -> Became<(), GitAccountFailure> {
        let key = KeyPath::of_command(cleared.seen());
        match accepted_keys::accept(&cleared.target().asked.top, key.as_ref()) {
            Ok(()) => Became::Done(()),
            Err(error) => Became::NotDone(GitAccountFailure::of_a_file(&error)),
        }
    }

    fn claims(targets: &[(Accepting, String)]) -> Vec<Claim> {
        let of_one =
            |(accepting, _): &(Accepting, String)| claims_of(&accepting.asked.top, Part::Remote);
        targets.iter().flat_map(of_one).collect()
    }
}
