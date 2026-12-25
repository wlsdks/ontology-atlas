use std::path::Path;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use confined_files::{VaultRoot, is_within, real_path};
use folder_answers::listed_folder::{is_on_this_disk, of_listed_folder};
use folder_answers::picked_folder::map_beside_others;
use folder_projects::{Desk, NotOpened};
use map_model::{MapGraph, MapRows, SmallMap};
use open_folder::OpenFolder;
use rayon::ThreadPoolBuilder;

use crate::vault::{GrantedVault, may_open_project};

/// Projects are read one after another, and more only adds work.
const READERS: usize = 2;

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

    /// Projects of one folder take turns, so a disk that does not answer leaves the others theirs.
    fn subject(input: &Self::Input) -> Option<Subject> {
        let project = Path::new(input.path.as_str());
        let folder = project.parent().unwrap_or(project);
        Some(Subject::of(&folder.to_string_lossy()))
    }
}

impl Fetches<ProjectsFolderMap> for Desk {
    fn fetch(
        &self,
        input: ProjectsFolderMapInput,
        budget: &Budget,
    ) -> Result<ProjectMap, Halt<NotOpened>> {
        let project = Path::new(input.path.as_str());
        self.has_open(project).map_err(Halt::Refused)?;
        let gone = || Halt::Refused(NotOpened::AllGone);
        // A link that took its place may lead to another folder that Atlas may read.
        if !may_open_project(project) {
            return Err(gone());
        }
        let inside = map_beside_others(&opened(project).ok_or_else(gone)?).map_err(|_| gone())?;
        budget.left()?;
        let Some(inside) = inside else {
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
        let is_in_it = real_path(&map).is_ok_and(|real| is_within(project, &real));
        let root = (is_in_it.then(|| opened(&map)).flatten()).ok_or_else(gone)?;
        if !is_on_this_disk(&root) {
            return Err(gone());
        }
        // Its own threads: where the disk stops answering, no other reader waits behind them.
        let threads = ThreadPoolBuilder::new().num_threads(READERS).build();
        let read = || of_listed_folder(root, |folder, _| small_of(folder));
        let small = threads.map_err(|_| gone())?.install(read);
        Ok(ProjectMap {
            map: Some(map.to_string_lossy().into_owned()),
            small: small.map_err(|_| gone())?,
        })
    }
}

fn opened(path: &Path) -> Option<VaultRoot> {
    let granted = GrantedVault::named(&path.to_string_lossy()).ok()?;
    granted.open().ok()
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
