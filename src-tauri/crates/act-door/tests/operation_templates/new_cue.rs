use std::convert::Infallible;

use atlas_contract::{Cue, Gives, Operation, wire};

use crate::the_domain::TheDomain;

pub(crate) struct NewCue;

#[wire(input)]
pub(crate) struct NewCueInput {}

impl Operation for NewCue {
    const NAME: &'static str = "new_cue";
    const SUMMARY: &'static str = "What it answers.";
}

impl Cue for NewCue {
    const NEVER_WAITS: &'static str = "say why it never waits";
    type Input = NewCueInput;
    type Failure = Infallible;
}

impl Gives<NewCue> for TheDomain {
    fn give(&self, _: NewCueInput) -> Result<(), Infallible> {
        Ok(())
    }
}
