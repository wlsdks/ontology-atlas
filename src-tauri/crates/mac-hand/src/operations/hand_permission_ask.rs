use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, FailureClass, FailureCode, Halt, Operation, lists_codes, wire};

use crate::Desk;
use crate::state::HandPermission;

pub(crate) struct HandPermissionAsk;

#[wire(input)]
pub(crate) struct HandPermissionAskInput {}

pub(crate) struct HelperToAllow;

#[derive(PartialEq)]
pub(crate) struct PermissionSeen(HandPermission);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum HandPermissionAskFailure {
    NotOffered,
    HelperNotThere,
}

#[lists_codes]
impl FailureCode for HandPermissionAskFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotOffered => "hand-not-offered",
            Self::HelperNotThere => "hand-helper-not-there",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotOffered | Self::HelperNotThere => FailureClass::Outside,
        }
    }
}

impl Operation for HandPermissionAsk {
    const NAME: &'static str = "hand_permission_ask";
    const SUMMARY: &'static str =
        "Puts Atlas Hand in the list of System Settings, where the person switches it on.";
}

impl Act for HandPermissionAsk {
    type Input = HandPermissionAskInput;
    type Shown = ();
    type Did = ();
    type Failure = HandPermissionAskFailure;
}

impl Performs<HandPermissionAsk> for Desk {
    type Target = HelperToAllow;
    type Seen = PermissionSeen;

    fn offer(&self, _: HandPermissionAskInput, _: &Budget) -> OfferOf<HandPermissionAsk, Self> {
        let target = HelperToAllow;
        let seen = Performs::<HandPermissionAsk>::look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, _: &HelperToAllow) -> Result<PermissionSeen, HandPermissionAskFailure> {
        let is = self.board().permission_at_all();
        let is_offered = self.parts().is_offered;
        is_offered
            .then_some(PermissionSeen(is))
            .ok_or(HandPermissionAskFailure::NotOffered)
    }

    fn recorded(_: &HelperToAllow, _: &PermissionSeen) -> Record {
        Record::default().name("name", "Atlas Hand")
    }

    fn perform(
        &self,
        _: Cleared<'_, HelperToAllow, PermissionSeen>,
    ) -> Became<(), HandPermissionAskFailure> {
        if self.asks_macos(None).is_some() {
            Became::Done(())
        } else {
            Became::NotDone(HandPermissionAskFailure::HelperNotThere)
        }
    }
}
