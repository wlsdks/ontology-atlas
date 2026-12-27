use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, FailureClass, FailureCode, Halt, Operation, lists_codes, wire};

use crate::Desk;
use crate::switch::StillOff;

/// Offered to the page alone, so no agent can call it.
pub(crate) struct HandTurnOn;

#[wire(input)]
pub(crate) struct HandTurnOnInput {}

pub(crate) struct SwitchToTurn;

/// How often it was turned before: a press made before the person turned it off again turns nothing on.
#[derive(PartialEq)]
pub(crate) struct TurnedBefore(u64);

#[lists_codes]
impl FailureCode for StillOff {
    fn code(&self) -> &'static str {
        match self {
            Self::NotKept => "hand-on-not-kept",
            Self::TurnedOffAgain => "hand-turned-off-again",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotKept => FailureClass::Outside,
            Self::TurnedOffAgain => FailureClass::Changed,
        }
    }
}

impl Operation for HandTurnOn {
    const NAME: &'static str = "hand_turn_on";
    const SUMMARY: &'static str = "Lets agents use the allowed apps of this Mac again.";
}

impl Act for HandTurnOn {
    type Input = HandTurnOnInput;
    type Shown = ();
    type Did = ();
    type Failure = StillOff;
}

impl Performs<HandTurnOn> for Desk {
    type Target = SwitchToTurn;
    type Seen = TurnedBefore;

    fn offer(&self, _: HandTurnOnInput, _: &Budget) -> OfferOf<HandTurnOn, Self> {
        let target = SwitchToTurn;
        let seen = Performs::<HandTurnOn>::look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, _: &SwitchToTurn) -> Result<TurnedBefore, StillOff> {
        Ok(TurnedBefore(self.board().switch.turned()))
    }

    fn recorded(_: &SwitchToTurn, _: &TurnedBefore) -> Record {
        Record::default().name("name", "Mac control")
    }

    fn perform(&self, cleared: Cleared<'_, SwitchToTurn, TurnedBefore>) -> Became<(), StillOff> {
        match self.turns_on(cleared.seen().0) {
            Ok(()) => Became::Done(()),
            Err(why) => Became::NotDone(why),
        }
    }
}
