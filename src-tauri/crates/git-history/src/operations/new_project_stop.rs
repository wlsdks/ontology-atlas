use std::convert::Infallible;

use atlas_contract::{Cue, Gives, Operation, wire};

use crate::reads::Reads;

pub(crate) struct NewProjectStop;

#[wire(input)]
pub(crate) struct NewProjectStopInput {}

impl Operation for NewProjectStop {
    const NAME: &'static str = "new_project_stop";
    const SUMMARY: &'static str = "Ends the clone under way.";
}

impl Cue for NewProjectStop {
    const NEVER_WAITS: &'static str = "it sets one mark in memory, which the clone's run asks for";
    type Input = NewProjectStopInput;
    type Failure = Infallible;
}

impl Gives<NewProjectStop> for Reads {
    fn give(&self, _: NewProjectStopInput) -> Result<(), Infallible> {
        self.new_projects.stop();
        Ok(())
    }
}
