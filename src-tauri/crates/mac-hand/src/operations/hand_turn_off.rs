use std::sync::Arc;

use act_door::{
    Became, Cleared, EffectOf, LineFollows, OfferOf, Offered, Performs, Record, StopsFirst,
};
use atlas_contract::{Act, Budget, FailureClass, FailureCode, Halt, Operation, lists_codes, wire};

use crate::Desk;

pub(crate) struct HandTurnOff;

#[wire(input)]
pub(crate) struct HandTurnOffInput {}

pub(crate) struct EveryApp;

/// That this Atlas has the hand at all. Whether it is on is not asked: turned on meanwhile, it is turned off
/// all the same.
#[derive(PartialEq)]
pub(crate) struct IsThere(bool);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum HandTurnOffFailure {
    NotOffered,
}

#[lists_codes]
impl FailureCode for HandTurnOffFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotOffered => "hand-not-offered",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotOffered => FailureClass::Outside,
        }
    }
}

impl Operation for HandTurnOff {
    const NAME: &'static str = "hand_turn_off";
    const SUMMARY: &'static str =
        "Stops every agent in the apps of this Mac and lets none in until the person turns it on.";
}

impl Act for HandTurnOff {
    type Input = HandTurnOffInput;
    type Shown = ();
    /// The state tells whether it was kept.
    type Did = ();
    type Failure = HandTurnOffFailure;
}

impl Performs<HandTurnOff> for Desk {
    type Target = EveryApp;
    type Seen = IsThere;

    const NEEDS_NO_LOG: Option<EffectOf<HandTurnOff, Self, LineFollows>> = Some(|desk, _| {
        desk.turns_off();
        Became::Done(())
    });

    const STOPS_FIRST: Option<fn(&Arc<Self>, &EveryApp) -> StopsFirst> = Some(|desk, _| {
        let desk = Arc::clone(desk);
        Box::new(move || desk.stops_every_agent())
    });

    fn offer(&self, _: HandTurnOffInput, _: &Budget) -> OfferOf<HandTurnOff, Self> {
        let seen = Performs::<HandTurnOff>::look(self, &EveryApp).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(EveryApp, seen)],
        })
    }

    fn look(&self, _: &EveryApp) -> Result<IsThere, HandTurnOffFailure> {
        let is_offered = self.parts().is_offered;
        is_offered
            .then_some(IsThere(true))
            .ok_or(HandTurnOffFailure::NotOffered)
    }

    fn recorded(_: &EveryApp, _: &IsThere) -> Record {
        Record::default().name("name", "Mac control")
    }

    fn perform(&self, _: Cleared<'_, EveryApp, IsThere>) -> Became<(), HandTurnOffFailure> {
        self.turns_off();
        Became::Done(())
    }
}
