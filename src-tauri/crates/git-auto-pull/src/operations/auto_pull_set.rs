use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, wire};
use granted_vault::AskedVault;

use crate::AutoPull;
use crate::act_failure::AutoPullFailure;
use crate::looking::{Found, find_main};
use crate::reading::Asked;

/// A person's consent, and so an act: from its line on, Atlas asks origin and moves `main` with no press.
pub(crate) struct AutoPullSet;

#[wire(input)]
pub(crate) struct AutoPullSetInput {
    pub(crate) vault_path: AskedVault,
    pub(crate) is_on: bool,
}

impl Operation for AutoPullSet {
    const NAME: &'static str = "auto_pull_set";
    const SUMMARY: &'static str = "Switches on or off that new commits of origin's main come into main of this repository by themselves.";
}

impl Act for AutoPullSet {
    type Input = AutoPullSetInput;
    type Shown = ();
    type Did = ();
    type Failure = AutoPullFailure;
}

pub(crate) struct Choice {
    asked: Asked,
    /// The one that is brought up to date.
    branch: Option<String>,
    is_on: bool,
}

#[derive(PartialEq)]
pub(crate) struct WasOn(bool);

impl Performs<AutoPullSet> for AutoPull {
    type Target = Choice;
    type Seen = WasOn;

    fn offer(&self, input: AutoPullSetInput, _: &Budget) -> OfferOf<AutoPullSet, Self> {
        let asked = Asked::of(&input.vault_path).map_err(Halt::Refused)?;
        let found = find_main(&asked.top);
        let branch = match found {
            Ok(Found::Main(main)) => Some(main.branch),
            // It can be switched off whatever became of the repository.
            _ if !input.is_on => None,
            Ok(Found::NoOrigin) => return Err(Halt::Refused(AutoPullFailure::NoOrigin)),
            Ok(Found::NoBranch { .. }) => return Err(Halt::Refused(AutoPullFailure::NoBranch)),
            Err(_) => return Err(Halt::Refused(AutoPullFailure::GitStopped)),
        };
        let choice = Choice {
            asked,
            branch,
            is_on: input.is_on,
        };
        let was_on = WasOn(self.is_on(&choice.asked.repository));
        Ok(Offered {
            shown: (),
            targets: vec![(choice, was_on)],
        })
    }

    fn look(&self, choice: &Choice) -> Result<WasOn, AutoPullFailure> {
        Ok(WasOn(self.is_on(&choice.asked.repository)))
    }

    fn recorded(choice: &Choice, before: &WasOn) -> Record {
        let line = Record::default().in_repository(&choice.asked.top);
        let line = match &choice.branch {
            Some(branch) => line.name("branch", branch),
            None => line,
        };
        line
            .number("was-on", before.0.into())
            .number("on", choice.is_on.into())
    }

    fn perform(&self, cleared: Cleared<'_, Choice, WasOn>) -> Became<(), AutoPullFailure> {
        let Choice { asked, is_on, .. } = cleared.target();
        let folder = is_on.then_some(asked.folder.as_path());
        if self.switch(&asked.repository, folder) {
            Became::Done(())
        } else {
            Became::NotDone(AutoPullFailure::NotKept)
        }
    }
}
