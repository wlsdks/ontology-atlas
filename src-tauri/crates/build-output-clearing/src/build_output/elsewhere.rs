//! The other repositories the person opened in Atlas: which could be read and cleared, and no size of any.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use agents_at_work::asked_repository::{AskedRepository, chosen_folders};
use confined_files::{real_path, repository_folder};
use machine_calls::home::home_folder;

use super::computer::Computer;
use super::find::{checkout_around, worktrees_with};
use super::{BuildOutput, BuildOutputElsewhere, RepositoryElsewhere};

pub(super) const MOST: usize = 50;

impl BuildOutput {
    /// Each repository once, but for the one `root` lies in. It opens the small files in which Git names a
    /// repository's worktrees and nothing else. O(chosen folders + their worktrees).
    pub(crate) fn elsewhere(&self, root: &Path) -> BuildOutputElsewhere {
        let Some(computer) = &self.0.computer else {
            return BuildOutputElsewhere::default();
        };
        let device_here = computer.volume(root).map(|volume| volume.device).ok();
        let mut told = HashSet::from([repository_folder(root)]);
        let mut found = chosen_folders()
            .into_iter()
            .filter_map(|folder| {
                let checkout = checkout_around(&folder);
                let repository = repository_folder(&checkout);
                if told.contains(&repository) {
                    return None;
                }
                let named = folder_to_name(&checkout, &**computer)?;
                told.insert(repository);
                Some(named)
            })
            .take(MOST + 1);
        let mut named: Vec<(PathBuf, u64)> = found.by_ref().take(MOST).collect();
        let has_more = found.next().is_some();
        named.sort_by_cached_key(|(path, _)| (name_of(path).to_lowercase(), path.clone()));
        let home = home_folder().and_then(|home| real_path(&home).ok());
        let repositories = named.iter().map(|(path, device)| RepositoryElsewhere {
            path: path.to_string_lossy().into_owned(),
            name: name_of(path),
            shown_path: shown(path, home.as_deref()),
            is_on_same_disk: device_here == Some(*device),
        });
        BuildOutputElsewhere {
            repositories: repositories.collect(),
            has_more,
        }
    }
}

/// The main checkout of the repository `checkout` is one of, or `checkout` itself, whichever is granted and
/// on a disk where clearing is offered, with the device of that disk. `None` too where the repository does not list `checkout`: from a
/// copied worktree nothing can be reached.
fn folder_to_name(checkout: &Path, computer: &dyn Computer) -> Option<(PathBuf, u64)> {
    let worktrees = worktrees_with(checkout);
    let (main, _) = worktrees.first()?;
    [main.as_path(), checkout].into_iter().find_map(|folder| {
        // A name that is no text could not be handed back.
        let path = AskedRepository::from(folder.to_str()?.to_owned());
        let path = path.granted().ok()?;
        let volume = computer.volume(&path).ok()?;
        volume.is_local_apfs.then_some((path, volume.device))
    })
}

fn name_of(path: &Path) -> String {
    let name = path.file_name().unwrap_or(path.as_os_str());
    name.to_string_lossy().into_owned()
}

fn shown(path: &Path, home: Option<&Path>) -> String {
    match home.and_then(|home| path.strip_prefix(home).ok()) {
        Some(below) if below.as_os_str().is_empty() => "~".into(),
        Some(below) => format!("~/{}", below.display()),
        None => path.display().to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_place_is_shortened_by_the_home_folder_alone() {
        let home = Some(Path::new("/Users/me"));
        let shown = |path: &str| shown(Path::new(path), home);
        assert_eq!(shown("/Users/me/dev/shop"), "~/dev/shop");
        assert_eq!(shown("/Users/me"), "~");
        assert_eq!(shown("/Users/mel/shop"), "/Users/mel/shop");
    }
}
