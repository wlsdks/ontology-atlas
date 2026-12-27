use std::sync::Arc;

use act_door::{
    Became, Cleared, EffectOf, LineFollows, OfferOf, Offered, Performs, Record, StopsFirst,
};
use atlas_contract::{Act, Budget, Halt, Operation, wire};

use crate::Desk;
use crate::operations::hand_turn_off::HandTurnOffFailure;

pub(crate) struct HandEveryAppOff;

#[wire(input)]
pub(crate) struct HandEveryAppOffInput {}

pub(crate) struct YesForEveryApp;

/// That this Atlas has the hand at all. Whether every app is allowed now is not asked: allowed meanwhile, it
/// ends all the same.
#[derive(PartialEq)]
pub(crate) struct IsThere(bool);

impl Operation for HandEveryAppOff {
    const NAME: &'static str = "hand_every_app_off";
    const SUMMARY: &'static str = "Lets agents use only the picked apps of this Mac again.";
}

impl Act for HandEveryAppOff {
    type Input = HandEveryAppOffInput;
    type Shown = ();
    /// The state tells whether it was kept.
    type Did = ();
    type Failure = HandTurnOffFailure;
}

impl Performs<HandEveryAppOff> for Desk {
    type Target = YesForEveryApp;
    type Seen = IsThere;

    const NEEDS_NO_LOG: Option<EffectOf<HandEveryAppOff, Self, LineFollows>> = Some(|desk, _| {
        desk.ends_every_app();
        Became::Done(())
    });

    const STOPS_FIRST: Option<fn(&Arc<Self>, &YesForEveryApp) -> StopsFirst> = Some(|desk, _| {
        let desk = Arc::clone(desk);
        Box::new(move || desk.asks_for_each_app_again())
    });

    fn offer(&self, _: HandEveryAppOffInput, _: &Budget) -> OfferOf<HandEveryAppOff, Self> {
        let seen =
            Performs::<HandEveryAppOff>::look(self, &YesForEveryApp).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(YesForEveryApp, seen)],
        })
    }

    fn look(&self, _: &YesForEveryApp) -> Result<IsThere, HandTurnOffFailure> {
        let is_offered = self.parts().is_offered;
        is_offered
            .then_some(IsThere(true))
            .ok_or(HandTurnOffFailure::NotOffered)
    }

    fn recorded(_: &YesForEveryApp, _: &IsThere) -> Record {
        Record::default().name("name", "Every app of this Mac")
    }

    fn perform(&self, _: Cleared<'_, YesForEveryApp, IsThere>) -> Became<(), HandTurnOffFailure> {
        self.ends_every_app();
        Became::Done(())
    }
}
