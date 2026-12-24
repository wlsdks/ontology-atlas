use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};

use crate::the_domain::TheDomain;

pub(crate) struct NewAct;

#[wire(input)]
pub(crate) struct NewActInput {
    name: Text<255>,
}

/// What a person is shown before the press: exactly what goes.
#[wire(output)]
pub(crate) struct NewActShown {
    name: String,
}

pub(crate) struct NewActTarget {
    name: String,
}

/// Every fact the choice rested on. The door reads it again at the press, and changes nothing once it differs.
#[derive(PartialEq)]
pub(crate) struct NewActSeen {
    text: String,
}

pub(crate) enum NewActFailure {
    NewActGone,
}

#[lists_codes]
impl FailureCode for NewActFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NewActGone => "new-act-gone",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NewActGone => FailureClass::Changed,
        }
    }
}

impl Operation for NewAct {
    const NAME: &'static str = "new_act";
    const SUMMARY: &'static str = "What it answers.";
}

impl Act for NewAct {
    type Input = NewActInput;
    type Shown = NewActShown;
    type Did = ();
    type Failure = NewActFailure;
}

impl Performs<NewAct> for TheDomain {
    type Target = NewActTarget;
    type Seen = NewActSeen;

    fn offer(&self, input: NewActInput, _: &Budget) -> OfferOf<NewAct, Self> {
        let target = NewActTarget {
            name: input.name.as_str().to_string(),
        };
        let seen = Performs::<NewAct>::look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: NewActShown {
                name: target.name.clone(),
            },
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, _: &NewActTarget) -> Result<NewActSeen, NewActFailure> {
        Err(NewActFailure::NewActGone)
    }

    fn recorded(target: &NewActTarget, _: &NewActSeen) -> Record {
        Record::default().name("name", &target.name)
    }

    fn perform(&self, cleared: Cleared<'_, NewActTarget, NewActSeen>) -> Became<(), NewActFailure> {
        let _ = (cleared.target(), cleared.turn());
        Became::NotDone(NewActFailure::NewActGone)
    }
}
