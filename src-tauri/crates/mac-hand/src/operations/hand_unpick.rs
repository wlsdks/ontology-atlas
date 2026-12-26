use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};
use hand_rules::names::AppPicked;

use crate::Desk;

pub(crate) struct HandUnpick;

#[wire(input)]
pub(crate) struct HandUnpickInput {
    /// The bundle identifier of an app that is picked.
    id: Text<255>,
}

pub(crate) struct AppToUnpick(String);

#[derive(PartialEq)]
pub(crate) struct PickSeen(AppPicked);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum HandUnpickFailure {
    AppNotPicked,
    /// The Keychain did not take the change.
    NotKept,
}

#[lists_codes]
impl FailureCode for HandUnpickFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::AppNotPicked => "hand-app-not-picked",
            Self::NotKept => "hand-picks-not-kept",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::AppNotPicked => FailureClass::Changed,
            Self::NotKept => FailureClass::Outside,
        }
    }
}

impl Operation for HandUnpick {
    const NAME: &'static str = "hand_unpick";
    const SUMMARY: &'static str =
        "Takes one app off the list, so no agent looks at it or presses it.";
}

impl Act for HandUnpick {
    type Input = HandUnpickInput;
    type Shown = ();
    type Did = ();
    type Failure = HandUnpickFailure;
}

impl Performs<HandUnpick> for Desk {
    type Target = AppToUnpick;
    type Seen = PickSeen;

    fn offer(&self, input: HandUnpickInput, _: &Budget) -> OfferOf<HandUnpick, Self> {
        let target = AppToUnpick(input.id.as_str().to_ascii_lowercase());
        let seen = Performs::<HandUnpick>::look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, target: &AppToUnpick) -> Result<PickSeen, HandUnpickFailure> {
        self.read_what_is_kept();
        let board = self.board();
        let picked = board.picks.find(&target.0);
        let picked = picked.ok_or(HandUnpickFailure::AppNotPicked)?;
        Ok(PickSeen(picked.clone()))
    }

    fn recorded(target: &AppToUnpick, seen: &PickSeen) -> Record {
        Record::default()
            .name("app", &target.0)
            .name("name", &seen.0.name)
    }

    /// Also in the conversations it was allowed in by itself: taken off the list it is asked for anew.
    fn perform(
        &self,
        cleared: Cleared<'_, AppToUnpick, PickSeen>,
    ) -> Became<(), HandUnpickFailure> {
        let id = &cleared.seen().0.app.id;
        if self.change_picks(|picks| picks.remove(id)).is_err() {
            return Became::NotDone(HandUnpickFailure::NotKept);
        }
        self.board()
            .talks()
            .for_each(|talk| talk.take_grant_back(id));
        Became::Done(())
    }
}
