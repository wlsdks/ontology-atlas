use std::convert::Infallible;

use atlas_contract::{Cue, Gives, Operation, wire};
use folder_projects::Desk;

pub(crate) struct ProjectsFolderLookAgain;

#[wire(input)]
pub(crate) struct ProjectsFolderLookAgainInput {}

impl Operation for ProjectsFolderLookAgain {
    const NAME: &'static str = "projects_folder_look_again";
    const SUMMARY: &'static str =
        "Looks through the picked folder again, as after the person allowed it.";
}

impl Cue for ProjectsFolderLookAgain {
    const NEVER_WAITS: &'static str = "it starts a thread and waits for nothing of it";
    type Input = ProjectsFolderLookAgainInput;
    type Failure = Infallible;
}

impl Gives<ProjectsFolderLookAgain> for Desk {
    fn give(&self, _: ProjectsFolderLookAgainInput) -> Result<(), Infallible> {
        self.begin_again();
        Ok(())
    }
}

#[cfg(test)]
#[path = "projects_folder_look_again_tests.rs"]
mod tests;
