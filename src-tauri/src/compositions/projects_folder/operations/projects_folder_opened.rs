use std::convert::Infallible;

use atlas_contract::{Answers, Operation, Query, wire};
use folder_projects::{Desk, OpenedSeen};

/// Asked again while a look behind the open projects goes on, and after each change.
pub(crate) struct ProjectsFolderOpened;

#[wire(input)]
pub(crate) struct ProjectsFolderOpenedInput {
    /// The number of the answer the page has; 0 before the first.
    after: u32,
}

impl Operation for ProjectsFolderOpened {
    const NAME: &'static str = "projects_folder_opened";
    const SUMMARY: &'static str = "The projects of a picked folder that are open together, where that is newer than the page's answer.";
}

impl Query for ProjectsFolderOpened {
    const NEVER_WAITS: &'static str = "it copies the open choice, which is kept in memory";
    type Input = ProjectsFolderOpenedInput;
    type Output = OpenedSeen;
    type Failure = Infallible;
}

impl Answers<ProjectsFolderOpened> for Desk {
    fn answer(&self, input: ProjectsFolderOpenedInput) -> Result<OpenedSeen, Infallible> {
        Ok(self.opened(input.after))
    }
}

#[cfg(test)]
#[path = "projects_folder_opened_tests.rs"]
mod tests;
