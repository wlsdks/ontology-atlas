use std::convert::Infallible;

use atlas_contract::{Cue, Gives, Operation, wire};
use folder_projects::Desk;

pub(crate) struct ProjectsFolderStop;

#[wire(input)]
pub(crate) struct ProjectsFolderStopInput {}

impl Operation for ProjectsFolderStop {
    const NAME: &'static str = "projects_folder_stop";
    const SUMMARY: &'static str = "Ends the look through the picked folder with what it has.";
}

impl Cue for ProjectsFolderStop {
    const NEVER_WAITS: &'static str =
        "it sets one mark in memory, which the look reads before each folder";
    type Input = ProjectsFolderStopInput;
    type Failure = Infallible;
}

impl Gives<ProjectsFolderStop> for Desk {
    fn give(&self, _: ProjectsFolderStopInput) -> Result<(), Infallible> {
        self.stop();
        Ok(())
    }
}

#[cfg(test)]
#[path = "projects_folder_stop_tests.rs"]
mod tests;
