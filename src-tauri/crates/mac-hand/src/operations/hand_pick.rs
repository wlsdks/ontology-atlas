use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};
use hand_rules::names::AppCopy;

use crate::Desk;
use crate::state::PickRow;
use crate::system_calls::installed_apps::installed_apps;

/// The person's consent that agents may look at and press this app.
pub(crate) struct HandPick;

#[wire(input)]
pub(crate) struct HandPickInput {
    /// The bundle identifier of an app `hand_apps` told.
    id: Text<255>,
}

pub(crate) struct AppToPick(String);

/// The copy that is picked: another at another path is not.
#[derive(PartialEq)]
pub(crate) struct CopySeen(AppCopy);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum HandPickFailure {
    AppNotFound,
}

#[lists_codes]
impl FailureCode for HandPickFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::AppNotFound => "hand-app-not-found",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::AppNotFound => FailureClass::Changed,
        }
    }
}

impl Operation for HandPick {
    const NAME: &'static str = "hand_pick";
    const SUMMARY: &'static str = "Lets agents look at and press one app of this Mac from now on.";
}

impl Act for HandPick {
    type Input = HandPickInput;
    type Shown = ();
    type Did = PickRow;
    type Failure = HandPickFailure;
}

impl Performs<HandPick> for Desk {
    type Target = AppToPick;
    type Seen = CopySeen;

    fn offer(&self, input: HandPickInput, _: &Budget) -> OfferOf<HandPick, Self> {
        let target = AppToPick(input.id.as_str().to_ascii_lowercase());
        let seen = Performs::<HandPick>::look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, target: &AppToPick) -> Result<CopySeen, HandPickFailure> {
        let mut apps = installed_apps().into_iter();
        let found = apps.find(|app| app.copy.id.as_str() == target.0);
        let found = found.ok_or(HandPickFailure::AppNotFound)?;
        Ok(CopySeen(found.copy))
    }

    fn recorded(target: &AppToPick, _: &CopySeen) -> Record {
        Record::default().name("app", &target.0)
    }

    /// Nothing is kept yet, so nothing is picked.
    fn perform(
        &self,
        _: Cleared<'_, AppToPick, CopySeen>,
    ) -> Became<PickRow, HandPickFailure> {
        Became::NotDone(HandPickFailure::AppNotFound)
    }
}
