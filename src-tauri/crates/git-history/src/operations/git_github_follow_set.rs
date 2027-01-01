use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, wire};
use granted_vault::AskedVault;

use crate::github_checks::follow::{FollowFailure, FollowPlace};
use crate::reads::Reads;

/// A person's consent, and so an act: from its line on, Atlas asks GitHub about this repository with no press.
pub(crate) struct GitGithubFollowSet;

#[wire(input)]
pub(crate) struct GitGithubFollowSetInput {
    pub(crate) vault_path: AskedVault,
    pub(crate) is_on: bool,
}

impl Operation for GitGithubFollowSet {
    const NAME: &'static str = "git_github_follow_set";
    const SUMMARY: &'static str = "Switches on or off that Atlas asks GitHub for the checks and deployments of this repository by itself.";
}

impl Act for GitGithubFollowSet {
    type Input = GitGithubFollowSetInput;
    type Shown = ();
    type Did = ();
    type Failure = FollowFailure;
}

pub(crate) struct Choice {
    place: FollowPlace,
    is_on: bool,
}

#[derive(PartialEq)]
pub(crate) struct WasOn(bool);

impl Performs<GitGithubFollowSet> for Reads {
    type Target = Choice;
    type Seen = WasOn;

    fn offer(
        &self,
        input: GitGithubFollowSetInput,
        budget: &Budget,
    ) -> OfferOf<GitGithubFollowSet, Self> {
        let place = FollowPlace::of(&input.vault_path, budget).map_err(Halt::Refused)?;
        // It can be switched off wherever origin is by now.
        if input.is_on && place.repository.is_none() {
            return Err(Halt::Refused(FollowFailure::NotGithub));
        }
        let was_on = WasOn(self.github.is_switched_on(&place));
        let choice = Choice {
            place,
            is_on: input.is_on,
        };
        Ok(Offered {
            shown: (),
            targets: vec![(choice, was_on)],
        })
    }

    fn look(&self, choice: &Choice) -> Result<WasOn, FollowFailure> {
        Ok(WasOn(self.github.is_switched_on(&choice.place)))
    }

    fn recorded(choice: &Choice, before: &WasOn) -> Record {
        Record::default()
            .in_repository(&choice.place.top)
            .place("folder", &choice.place.top)
            .number("was-on", before.0.into())
            .number("on", choice.is_on.into())
    }

    fn perform(&self, cleared: Cleared<'_, Choice, WasOn>) -> Became<(), FollowFailure> {
        let Choice { place, is_on } = cleared.target();
        if self.github.switch(place, *is_on) {
            Became::Done(())
        } else {
            Became::NotDone(FollowFailure::NotKept)
        }
    }
}
