use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use control_tower::ProjectId;

/// Which project a folder belongs to: every folder of it, its worktrees included.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Projects(Vec<(PathBuf, Project)>);

#[derive(Debug, Clone, PartialEq, Eq)]
struct Project {
    id: ProjectId,
    is_repository: bool,
}

impl Projects {
    /// `worktrees_of` gives the worktrees of the repository a folder is the top of, its main checkout
    /// first, and nothing for any other folder. One that is no such top and lies in another chosen
    /// folder, as the documents of a repository do, is no project of its own.
    pub fn of(chosen: &[PathBuf], worktrees_of: impl Fn(&Path) -> Vec<PathBuf>) -> Self {
        let mut projects = BTreeMap::new();
        for folder in chosen {
            let mut folders = worktrees_of(folder);
            let is_inside_another = || {
                chosen
                    .iter()
                    .any(|other| other != folder && folder.starts_with(other))
            };
            if folders.is_empty() && is_inside_another() {
                continue;
            }
            let is_repository = !folders.is_empty();
            let top = folders.first().unwrap_or(folder).clone();
            // One picked by a worktree's folder lies in it, whatever the list of them says.
            folders.push(folder.clone());
            let id = ProjectId {
                name: name_of(&top),
                key: top.to_string_lossy().into_owned(),
            };
            let project = Project { id, is_repository };
            projects.extend(folders.into_iter().map(|folder| (folder, project.clone())));
        }
        Self(projects.into_iter().collect())
    }

    /// The project of the deepest folder that holds `folder`. O(folders).
    pub fn holding(&self, folder: &Path) -> Option<&ProjectId> {
        self.deepest(folder).map(|(_, project)| &project.id)
    }

    /// Its project, and the name of the project's worktree or folder it lies in.
    pub(crate) fn place_of(&self, folder: &Path) -> Option<(&ProjectId, String)> {
        let (of, project) = self.deepest(folder)?;
        Some((&project.id, name_of(of)))
    }

    /// The same, but only where it is a repository: Atlas's own screens show the sessions of one.
    pub fn repository_holding(&self, folder: &Path) -> Option<&ProjectId> {
        let (_, project) = self.deepest(folder)?;
        project.is_repository.then_some(&project.id)
    }

    fn deepest(&self, folder: &Path) -> Option<&(PathBuf, Project)> {
        let holding = self.0.iter().filter(|(of, _)| folder.starts_with(of));
        holding.max_by_key(|(of, _)| of.components().count())
    }
}

fn name_of(folder: &Path) -> String {
    let name = folder.file_name().unwrap_or(folder.as_os_str());
    name.to_string_lossy().into_owned()
}
