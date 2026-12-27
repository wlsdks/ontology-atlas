use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, FailureClass, FailureCode, Halt, Operation, lists_codes, wire};

use crate::Desk;
use crate::every_app::StillAsked;

pub(crate) struct HandEveryAppOn;

#[wire(input)]
pub(crate) struct HandEveryAppOnInput {}

pub(crate) struct AppsToAllow;

/// How often it had been turned off, so that an Off after the press is not overruled.
#[derive(PartialEq)]
pub(crate) struct EndedBefore(u64);

#[lists_codes]
impl FailureCode for StillAsked {
    fn code(&self) -> &'static str {
        match self {
            Self::NotKept => "hand-picks-not-kept",
            Self::EndedAgain => "hand-every-app-off-again",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotKept => FailureClass::Outside,
            Self::EndedAgain => FailureClass::Changed,
        }
    }
}

impl Operation for HandEveryAppOn {
    const NAME: &'static str = "hand_every_app_on";
    const SUMMARY: &'static str =
        "Lets agents use every app of this Mac that is not shut, without a pick.";
}

impl Act for HandEveryAppOn {
    type Input = HandEveryAppOnInput;
    type Shown = ();
    type Did = ();
    type Failure = StillAsked;
}

impl Performs<HandEveryAppOn> for Desk {
    type Target = AppsToAllow;
    type Seen = EndedBefore;

    fn offer(&self, _: HandEveryAppOnInput, _: &Budget) -> OfferOf<HandEveryAppOn, Self> {
        let seen = Performs::<HandEveryAppOn>::look(self, &AppsToAllow).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(AppsToAllow, seen)],
        })
    }

    fn look(&self, _: &AppsToAllow) -> Result<EndedBefore, StillAsked> {
        Ok(EndedBefore(self.board().every_app.ended()))
    }

    fn recorded(_: &AppsToAllow, _: &EndedBefore) -> Record {
        Record::default().name("name", "Every app of this Mac")
    }

    fn perform(&self, cleared: Cleared<'_, AppsToAllow, EndedBefore>) -> Became<(), StillAsked> {
        if let Err(why) = self.allows_every_app(cleared.seen().0) {
            return Became::NotDone(why);
        }
        // The page says from now on whether macOS allows it too. The person sees nothing of the question.
        self.later(|desk| {
            let _ = desk.sees_in_macos(None);
        });
        Became::Done(())
    }
}
