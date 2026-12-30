use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};

use crate::reads::Reads;
use crate::recent_projects::recent_projects;

pub(crate) struct VaultRecentProjects;

#[wire(input)]
pub(crate) struct VaultRecentProjectsInput {}

#[wire(output)]
pub(crate) struct RecentProjects {
    /// Their folders, the one worked on last first.
    folders: Vec<String>,
}

impl Operation for VaultRecentProjects {
    const NAME: &'static str = "vault_recent_projects";
    const SUMMARY: &'static str =
        "The Git repositories among the folders the person already opened to Atlas, newest work first.";
}

impl Fetch for VaultRecentProjects {
    const DEADLINE: Duration = Duration::from_secs(3);
    type Input = VaultRecentProjectsInput;
    type Output = RecentProjects;
    type Failure = Infallible;

    fn subject(_: &VaultRecentProjectsInput) -> Option<Subject> {
        None
    }
}

impl Fetches<VaultRecentProjects> for Reads {
    fn fetch(
        &self,
        _: VaultRecentProjectsInput,
        _: &Budget,
    ) -> Result<RecentProjects, Halt<Infallible>> {
        let folders = recent_projects().into_iter();
        Ok(RecentProjects {
            folders: folders
                .map(|folder| folder.to_string_lossy().into_owned())
                .collect(),
        })
    }
}
