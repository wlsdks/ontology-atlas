use std::convert::Infallible;

use atlas_contract::{Answers, Operation, Query, wire};
use folder_projects::{Desk, Seen};

/// The page asks it over and over while its window is open, so a look tells no page and piles up nothing.
pub(crate) struct ProjectsFolderSeen;

#[wire(input)]
pub(crate) struct ProjectsFolderSeenInput {
    /// The number of the answer the page has; 0 before the first.
    after: u32,
}

impl Operation for ProjectsFolderSeen {
    const NAME: &'static str = "projects_folder_seen";
    const SUMMARY: &'static str =
        "What is newer of the look through the picked folder than the answer the page has.";
}

impl Query for ProjectsFolderSeen {
    const NEVER_WAITS: &'static str =
        "it copies the last answer of the look, which another thread keeps in memory";
    type Input = ProjectsFolderSeenInput;
    type Output = Seen;
    type Failure = Infallible;
}

impl Answers<ProjectsFolderSeen> for Desk {
    fn answer(&self, input: ProjectsFolderSeenInput) -> Result<Seen, Infallible> {
        Ok(self.seen(input.after))
    }
}

#[cfg(test)]
#[path = "projects_folder_seen_tests.rs"]
mod tests;
