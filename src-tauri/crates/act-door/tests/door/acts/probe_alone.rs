//! An act of one target that says no more than an act must, and fails in its own words.

use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, FailureClass, FailureCode, Operation, lists_codes, wire};

use crate::world::World;

pub struct ProbeAlone;

#[wire(input)]
pub struct ProbeAloneInput {
    is_refused: bool,
}

pub struct TheFile {
    is_refused: bool,
}

#[derive(PartialEq)]
pub struct Size(usize);

pub enum ProbeAloneFailure {
    ProbeRefused,
}

#[lists_codes]
impl FailureCode for ProbeAloneFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::ProbeRefused => "probe-refused",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::ProbeRefused => FailureClass::Outside,
        }
    }
}

impl Operation for ProbeAlone {
    const NAME: &'static str = "probe_alone";
    const SUMMARY: &'static str = "Adds a byte to a file.";
}

impl Act for ProbeAlone {
    type Input = ProbeAloneInput;
    type Shown = ();
    type Did = ();
    type Failure = ProbeAloneFailure;
}

impl Performs<ProbeAlone> for World {
    type Target = TheFile;
    type Seen = Size;

    fn offer(&self, input: ProbeAloneInput, _: &Budget) -> OfferOf<ProbeAlone, Self> {
        let is_refused = input.is_refused;
        Ok(Offered {
            shown: (),
            targets: vec![(TheFile { is_refused }, Size(self.effects()))],
        })
    }

    fn look(&self, _: &TheFile) -> Result<Size, ProbeAloneFailure> {
        Ok(Size(self.effects()))
    }

    fn recorded(_: &TheFile, _: &Size) -> Record {
        Record::default()
    }

    fn perform(&self, cleared: Cleared<'_, TheFile, Size>) -> Became<(), ProbeAloneFailure> {
        if cleared.target().is_refused {
            return Became::NotDone(ProbeAloneFailure::ProbeRefused);
        }
        self.wait_at_the_gate();
        self.add(cleared.turn());
        Became::Done(())
    }
}
