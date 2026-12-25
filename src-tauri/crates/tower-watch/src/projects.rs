use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use control_tower::ProjectId;

/// Which project a folder belongs to: every folder of it, its worktrees included.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Projects(Vec<(PathBuf, ProjectId)>);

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
            let top = folders.first().unwrap_or(folder).clone();
            // One picked by a worktree's folder lies in it, whatever the list of them says.
            folders.push(folder.clone());
            let name = top.file_name().unwrap_or(top.as_os_str());
            let project = ProjectId {
                name: name.to_string_lossy().into_owned(),
                key: top.to_string_lossy().into_owned(),
            };
            projects.extend(folders.into_iter().map(|folder| (folder, project.clone())));
        }
        Self(projects.into_iter().collect())
    }

    /// The project of the deepest folder that holds `folder`. O(folders).
    pub fn holding(&self, folder: &Path) -> Option<&ProjectId> {
        let holding = self.0.iter().filter(|(of, _)| folder.starts_with(of));
        let deepest = holding.max_by_key(|(of, _)| of.components().count());
        deepest.map(|(_, project)| project)
    }
}
