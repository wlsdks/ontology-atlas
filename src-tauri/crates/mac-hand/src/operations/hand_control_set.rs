use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, FailureClass, FailureCode, Halt, Operation, lists_codes, wire};

use crate::Desk;

pub(crate) struct HandControlSet;

#[wire(input)]
pub(crate) struct HandControlSetInput {
    is_shown: bool,
}

pub(crate) struct ControlTo {
    is_shown: bool,
}

/// Whether it is shown now, as far as the person set it.
#[derive(PartialEq)]
pub(crate) struct IsShown(bool);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum HandControlSetFailure {
    NotKept,
}

#[lists_codes]
impl FailureCode for HandControlSetFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotKept => "hand-control-not-kept",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotKept => FailureClass::Outside,
        }
    }
}

impl Operation for HandControlSet {
    const NAME: &'static str = "hand_control_set";
    const SUMMARY: &'static str =
        "Shows or hides the small window that turns agents' use of this Mac off.";
}

impl Act for HandControlSet {
    type Input = HandControlSetInput;
    type Shown = ();
    type Did = ();
    type Failure = HandControlSetFailure;
}

impl Performs<HandControlSet> for Desk {
    type Target = ControlTo;
    type Seen = IsShown;

    fn offer(&self, input: HandControlSetInput, _: &Budget) -> OfferOf<HandControlSet, Self> {
        let target = ControlTo {
            is_shown: input.is_shown,
        };
        let seen = Performs::<HandControlSet>::look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, _: &ControlTo) -> Result<IsShown, HandControlSetFailure> {
        Ok(IsShown(self.board().control.told().is_shown))
    }

    fn recorded(target: &ControlTo, _: &IsShown) -> Record {
        let to = if target.is_shown { "shown" } else { "hidden" };
        Record::default()
            .name("name", "Mac control on the screen")
            .name("to", to)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, ControlTo, IsShown>,
    ) -> Became<(), HandControlSetFailure> {
        match self.sets_the_control(cleared.target().is_shown) {
            Ok(()) => Became::Done(()),
            Err(error) => {
                log::warn!("whether the control is on the screen is not kept: {error}");
                Became::NotDone(HandControlSetFailure::NotKept)
            }
        }
    }
}
