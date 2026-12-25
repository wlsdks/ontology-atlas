use std::convert::Infallible;
use std::path::Path;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, wire};
use folder_projects::Desk;

/// For the list of folders, where a picked folder is one row and not one for each of its projects.
pub(crate) struct ProjectsFolderChoices;

#[wire(input)]
pub(crate) struct ProjectsFolderChoicesInput {}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct FolderChoice {
    /// The folder the person picked.
    pub(crate) folder: String,
    /// Those of it that open with it.
    pub(crate) open: Vec<String>,
    /// Those of them that moved, for what was opened at the older place.
    pub(crate) moved: Vec<MovedProject>,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct MovedProject {
    pub(crate) from: String,
    pub(crate) to: String,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct FolderChoices {
    /// Empty too where the record cannot tell them.
    pub(crate) choices: Vec<FolderChoice>,
}

impl Operation for ProjectsFolderChoices {
    const NAME: &'static str = "projects_folder_choices";
    const SUMMARY: &'static str =
        "Every picked folder of several projects, with those that open together.";
}

impl Fetch for ProjectsFolderChoices {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = ProjectsFolderChoicesInput;
    type Output = FolderChoices;
    type Failure = Infallible;
}

impl Fetches<ProjectsFolderChoices> for Desk {
    fn fetch(
        &self,
        _: ProjectsFolderChoicesInput,
        _: &Budget,
    ) -> Result<FolderChoices, Halt<Infallible>> {
        let shown = |place: &Path| place.to_string_lossy().into_owned();
        let choices = self.chosen().unwrap_or_default().into_iter();
        let choices = choices
            .map(|one| FolderChoice {
                folder: shown(&one.folder),
                open: one.open.iter().map(|place| shown(place)).collect(),
                moved: (one.moved.iter())
                    .map(|(from, to)| MovedProject {
                        from: shown(from),
                        to: shown(to),
                    })
                    .collect(),
            })
            .filter(|one| !one.open.is_empty());
        Ok(FolderChoices {
            choices: choices.collect(),
        })
    }
}

#[cfg(test)]
#[path = "projects_folder_choices_tests.rs"]
mod tests;
