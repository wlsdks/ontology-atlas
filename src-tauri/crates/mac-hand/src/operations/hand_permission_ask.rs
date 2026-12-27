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
    SettingsNotOpened,
}

#[lists_codes]
impl FailureCode for HandPermissionAskFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotOffered => "hand-not-offered",
            Self::HelperNotThere => "hand-helper-not-there",
            Self::SettingsNotOpened => "hand-settings-not-opened",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotOffered | Self::HelperNotThere | Self::SettingsNotOpened => {
                FailureClass::Outside
            }
        }
    }
}

impl Operation for HandPermissionAsk {
    const NAME: &'static str = "hand_permission_ask";
    const SUMMARY: &'static str =
        "Has Atlas Hand ask macOS for its permission and opens the page where the person gives it.";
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
        // It asks first: macOS 27.3 then offers it under the plus as a recent request, and shows nothing.
        let Ok(is) = self.asks_macos(None) else {
            return Became::NotDone(HandPermissionAskFailure::HelperNotThere);
        };
        if !self.parts().computer.open_permission_page() {
            return Became::NotDone(HandPermissionAskFailure::SettingsNotOpened);
        }
        if is != HandPermission::Allowed {
            self.looks_for_the_switch();
        }
        Became::Done(())
    }
}
