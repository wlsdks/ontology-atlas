use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, wire};
use folder_projects::{Desk, NotOpened};

/// The page names no path: which folder it is was told by the look that Atlas made itself.
pub(crate) struct ProjectsFolderAsOne;

#[wire(input)]
pub(crate) struct ProjectsFolderAsOneInput {}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct AsOne {
    /// Atlas may open it until it quits, as after the system's panel.
    pub(crate) path: String,
}

impl Operation for ProjectsFolderAsOne {
    const NAME: &'static str = "projects_folder_as_one";
    const SUMMARY: &'static str =
        "Lets Atlas open the picked folder as one, or the one project in or around it.";
}

impl Fetch for ProjectsFolderAsOne {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = ProjectsFolderAsOneInput;
    type Output = AsOne;
    type Failure = NotOpened;
}

impl Fetches<ProjectsFolderAsOne> for Desk {
    fn fetch(&self, _: ProjectsFolderAsOneInput, _: &Budget) -> Result<AsOne, Halt<NotOpened>> {
        let path = self.allow_as_one().map_err(Halt::Refused)?;
        Ok(AsOne {
            path: path.to_string_lossy().into_owned(),
        })
    }
}

#[cfg(test)]
#[path = "projects_folder_as_one_tests.rs"]
mod tests;
