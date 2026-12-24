//! What a deleted worktree would take with it where `git status` does not look.

use std::path::{Path, PathBuf};

/// Several times what the builds and packages of a large repository hold.
pub const ENTRIES_LOOKED_AT: usize = 1_000_000;

/// The folder could not be looked through to its end, so nothing says that it is safe to delete.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Unfinished;

/// Every `.git`, file or folder, at any depth of `worktree` but its own, as paths from there.
/// Ignored folders are looked through too, and no link is followed, as Git follows none when it
/// deletes. More than `most_entries` entries, or a folder that cannot be read, is [`Unfinished`].
pub fn repositories_inside(
    worktree: &Path,
    most_entries: usize,
) -> Result<Vec<PathBuf>, Unfinished> {
    let mut left = most_entries;
    let mut folders = vec![worktree.to_path_buf()];
    let mut found = Vec::new();
    while let Some(folder) = folders.pop() {
        for entry in std::fs::read_dir(&folder).map_err(|_| Unfinished)? {
            let entry = entry.map_err(|_| Unfinished)?;
            left = left.checked_sub(1).ok_or(Unfinished)?;
            let path = entry.path();
            if entry.file_name().eq_ignore_ascii_case(".git") {
                if folder != worktree {
                    found.push(path.strip_prefix(worktree).unwrap_or(&path).to_path_buf());
                }
            } else if entry.file_type().map_err(|_| Unfinished)?.is_dir() {
                folders.push(path);
            }
        }
    }
    Ok(found)
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    #[test]
    fn a_repository_is_found_at_any_depth_and_a_cut_walk_says_so() {
        let folder = tempfile::tempdir().unwrap();
        let worktree = folder.path();
        fs::write(worktree.join(".git"), "gitdir: /elsewhere").unwrap();
        fs::create_dir_all(worktree.join("target/a")).unwrap();
        assert_eq!(repositories_inside(worktree, 3), Ok(vec![]));

        fs::write(worktree.join("target/a/.git"), "gitdir: /elsewhere").unwrap();
        fs::create_dir_all(worktree.join("target/b/.git")).unwrap();
        let mut found = repositories_inside(worktree, 6).unwrap();
        found.sort();
        let paths = ["target/a/.git", "target/b/.git"].map(PathBuf::from);
        assert_eq!(found, paths);
        assert_eq!(repositories_inside(worktree, 5), Err(Unfinished));
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_that_cannot_be_read_is_not_called_empty() {
        use std::os::unix::fs::PermissionsExt;

        let folder = tempfile::tempdir().unwrap();
        let shut = folder.path().join("shut");
        fs::create_dir(&shut).unwrap();
        fs::set_permissions(&shut, fs::Permissions::from_mode(0o000)).unwrap();
        let found = repositories_inside(folder.path(), 9);
        fs::set_permissions(&shut, fs::Permissions::from_mode(0o700)).unwrap();
        assert_eq!(found, Err(Unfinished));
    }

    #[cfg(unix)]
    #[test]
    fn no_link_is_followed() {
        let (folder, elsewhere) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        fs::create_dir(elsewhere.path().join(".git")).unwrap();
        std::os::unix::fs::symlink(elsewhere.path(), folder.path().join("link")).unwrap();
        assert_eq!(repositories_inside(folder.path(), 9), Ok(vec![]));
    }
}
