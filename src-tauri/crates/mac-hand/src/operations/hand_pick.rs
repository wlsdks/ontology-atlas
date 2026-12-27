use std::time::Duration;

use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};
use hand_rules::names::{AppCopy, AppPicked};

use crate::Desk;
use crate::desk::now_ms;
use crate::state::PickRow;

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
pub(crate) struct CopySeen {
    app: AppCopy,
    name: String,
    /// What its signature says, by which it is known from now on.
    requirement: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum HandPickFailure {
    AppNotFound,
    SeveralCopies,
    /// It is one no agent may ever use.
    AppShut,
    /// Nothing tells it from another app at its place.
    AppUnsigned,
    /// The Keychain did not take the pick.
    NotKept,
}

#[lists_codes]
impl FailureCode for HandPickFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::AppNotFound => "hand-app-not-found",
            Self::SeveralCopies => "hand-several-copies",
            Self::AppShut => "hand-app-shut",
            Self::AppUnsigned => "hand-app-unsigned",
            Self::NotKept => "hand-picks-not-kept",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::AppNotFound | Self::SeveralCopies => FailureClass::Changed,
            Self::AppShut | Self::AppUnsigned => FailureClass::Invalid,
            Self::NotKept => FailureClass::Outside,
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
        let apps = self.apps(Duration::ZERO);
        let mut found = apps.iter().filter(|app| app.copy.id.as_str() == target.0);
        let app = match (found.next(), found.next()) {
            (Some(app), None) => app,
            (None, _) => return Err(HandPickFailure::AppNotFound),
            (Some(_), Some(_)) => return Err(HandPickFailure::SeveralCopies),
        };
        if app.shut_for().is_some() {
            return Err(HandPickFailure::AppShut);
        }
        let signature = self.parts().computer.signature(&app.copy.path);
        let signature = signature.ok_or(HandPickFailure::AppUnsigned)?;
        Ok(CopySeen {
            app: app.copy.clone(),
            name: app.name.clone(),
            requirement: signature.requirement,
        })
    }

    fn recorded(target: &AppToPick, seen: &CopySeen) -> Record {
        Record::default()
            .name("app", &target.0)
            .name("name", &seen.name)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, AppToPick, CopySeen>,
    ) -> Became<PickRow, HandPickFailure> {
        let CopySeen {
            app,
            name,
            requirement,
        } = cleared.seen();
        let picked = AppPicked {
            app: app.clone(),
            name: name.clone(),
            requirement: requirement.clone(),
            at_ms: now_ms(),
        };
        if self.pick(picked.clone()).is_err() {
            return Became::NotDone(HandPickFailure::NotKept);
        }
        self.asks_macos_later(app.clone());
        Became::Done(self.board().row_of(&picked))
    }
}
