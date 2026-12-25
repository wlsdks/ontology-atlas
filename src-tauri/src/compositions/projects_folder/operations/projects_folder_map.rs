use std::path::Path;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use folder_answers::listed_folder::of_listed_folder;
use folder_answers::picked_folder::read_picked_folder;
use folder_projects::{Desk, NotOpened};
use map_model::{MapGraph, MapRows, SmallMap};
use open_folder::OpenFolder;

use crate::vault::GrantedVault;

/// Read when the page asks and then let go: of a project that is not in front, only this is kept.
pub(crate) struct ProjectsFolderMap;

#[wire(input)]
pub(crate) struct ProjectsFolderMapInput {
    /// Of an open project, as the page was told it.
    path: Text<4096>,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct ProjectMap {
    /// The folder of its map; `null` for a project without one.
    pub(crate) map: Option<String>,
    /// `null` without a map, and for one too large to be read beside others.
    pub(crate) small: Option<SmallMap>,
}

impl Operation for ProjectsFolderMap {
    const NAME: &'static str = "projects_folder_map";
    const SUMMARY: &'static str = "The map of one open project, drawn small.";
}

impl Fetch for ProjectsFolderMap {
    const DEADLINE: Duration = Duration::from_secs(20);
    type Input = ProjectsFolderMapInput;
    type Output = ProjectMap;
    type Failure = NotOpened;

    /// A project on a disk that does not answer leaves the others their turns.
    fn subject(input: &Self::Input) -> Option<Subject> {
        Some(Subject::of(input.path.as_str()))
    }
}

impl Fetches<ProjectsFolderMap> for Desk {
    fn fetch(
        &self,
        input: ProjectsFolderMapInput,
        _: &Budget,
    ) -> Result<ProjectMap, Halt<NotOpened>> {
        let project = Path::new(input.path.as_str());
        self.has_open(project).map_err(Halt::Refused)?;
        let opened = |path: &Path| {
            let granted = GrantedVault::named(&path.to_string_lossy()).ok()?;
            granted.open().ok()
        };
        let gone = || Halt::Refused(NotOpened::AllGone);
        let picked = read_picked_folder(&opened(project).ok_or_else(gone)?);
        let Some(inside) = picked.map else {
            return Ok(ProjectMap {
                map: None,
                small: None,
            });
        };
        let map = if inside.is_empty() {
            project.to_path_buf()
        } else {
            project.join(inside)
        };
        let small = of_listed_folder(opened(&map).ok_or_else(gone)?, |folder, _| small_of(folder));
        Ok(ProjectMap {
            map: Some(map.to_string_lossy().into_owned()),
            small: small.map_err(|_| gone())?,
        })
    }
}

/// Nothing in it is named, so no language is asked for.
fn small_of(folder: &OpenFolder) -> SmallMap {
    let rows = MapRows::held(folder.concepts(), folder.relations(), |concept| {
        &concept.title
    });
    MapGraph::new(rows.concepts, rows.relations).model().small()
}

#[cfg(test)]
#[path = "projects_folder_map_tests.rs"]
mod tests;
