use std::convert::Infallible;

use atlas_contract::{Cue, Gives, Operation, wire};
use folder_projects::Desk;

pub(crate) struct ProjectsFolderChoose;

#[wire(input)]
pub(crate) struct ProjectsFolderChooseInput {}

impl Operation for ProjectsFolderChoose {
    const NAME: &'static str = "projects_folder_choose";
    const SUMMARY: &'static str =
        "Looks through the folder whose projects are open, for the person to choose anew.";
}

impl Cue for ProjectsFolderChoose {
    const NEVER_WAITS: &'static str = "it starts a thread and waits for nothing of it";
    type Input = ProjectsFolderChooseInput;
    type Failure = Infallible;
}

impl Gives<ProjectsFolderChoose> for Desk {
    fn give(&self, _: ProjectsFolderChooseInput) -> Result<(), Infallible> {
        self.begin_choosing();
        Ok(())
    }
}

#[cfg(test)]
#[path = "projects_folder_choose_tests.rs"]
mod tests;
