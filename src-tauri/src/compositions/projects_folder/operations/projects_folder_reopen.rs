use std::convert::Infallible;
use std::path::PathBuf;

use atlas_contract::{Cue, Gives, Operation, Text, wire};
use folder_projects::Desk;

/// It grants nothing new: only projects the person opened from this folder before are opened again.
pub(crate) struct ProjectsFolderReopen;

#[wire(input)]
pub(crate) struct ProjectsFolderReopenInput {
    /// The place of the project in front, or of a folder in it, such as its map.
    in_front: Text<4096>,
}

impl Operation for ProjectsFolderReopen {
    const NAME: &'static str = "projects_folder_reopen";
    const SUMMARY: &'static str =
        "Opens the projects that were chosen together with the one in front, as after a restart.";
}

impl Cue for ProjectsFolderReopen {
    const NEVER_WAITS: &'static str = "it starts a thread and waits for nothing of it";
    type Input = ProjectsFolderReopenInput;
    type Failure = Infallible;
}

impl Gives<ProjectsFolderReopen> for Desk {
    fn give(&self, input: ProjectsFolderReopenInput) -> Result<(), Infallible> {
        self.begin_reopening(PathBuf::from(input.in_front.as_str()));
        Ok(())
    }
}

#[cfg(test)]
#[path = "projects_folder_reopen_tests.rs"]
mod tests;
