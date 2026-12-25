//! What a deleted worktree would take with it where `git status` does not look.

use std::collections::HashSet;
use std::io;
use std::path::{Path, PathBuf};

use crate::direct_read::read_whole;

/// Several times what the builds and packages of a large repository hold.
pub const ENTRIES_LOOKED_AT: usize = 1_000_000;

/// The folder could not be looked through to its end, so nothing says that it is safe to delete.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Unfinished;

/// Every `.git`, file or folder, at any depth of `worktree` but its own, and every other entry that
/// `is_sought` by its path from there, as such paths; what was found is not looked into. Ignored
/// folders are looked through too, and no link is followed, as Git follows none when it deletes.
/// More than `most_entries` entries, or a folder that cannot be read, is [`Unfinished`].
pub fn found_inside(
    worktree: &Path,
    most_entries: usize,
    is_sought: impl Fn(&Path) -> bool,
) -> Result<Vec<PathBuf>, Unfinished> {
    let mut left = most_entries;
    let mut folders = vec![worktree.to_path_buf()];
    let mut found = Vec::new();
    while let Some(folder) = folders.pop() {
        for entry in std::fs::read_dir(&folder).map_err(|_| Unfinished)? {
            let entry = entry.map_err(|_| Unfinished)?;
            left = left.checked_sub(1).ok_or(Unfinished)?;
            let path = entry.path();
            let inside = path.strip_prefix(worktree).unwrap_or(&path);
            let is_git = entry.file_name().eq_ignore_ascii_case(".git");
            if is_git && folder == worktree {
                continue;
            }
            if is_git || is_sought(inside) {
                found.push(inside.to_path_buf());
            } else if entry.file_type().map_err(|_| Unfinished)?.is_dir() {
                folders.push(path);
            }
        }
    }
    Ok(found)
}

/// [`found_inside`] for the `.git` of other repositories alone.
pub fn repositories_inside(
    worktree: &Path,
    most_entries: usize,
) -> Result<Vec<PathBuf>, Unfinished> {
    found_inside(worktree, most_entries, |_| false)
}

/// Where Git writes which branches a rebase or a bisect gives back when it ends. The worktree itself
/// is on no branch until then.
const HELD_IN: [&str; 4] = [
    "rebase-merge/head-name",
    "rebase-merge/update-refs",
    "rebase-apply/head-name",
    "BISECT_START",
];
const MOST_NAMES: u64 = 1024 * 1024;

/// The branches that an unfinished operation in `git_dir`, a worktree's own Git folder, holds
/// without `git worktree list` naming them. A commit id may stand among them.
pub fn branches_held(git_dir: &Path) -> io::Result<HashSet<String>> {
    let mut held = HashSet::new();
    for name in HELD_IN {
        let names = read_whole(&git_dir.join(name), MOST_NAMES)
            .ok_or_else(|| io::Error::other("a file of an unfinished operation was not read"))?;
        let names = String::from_utf8_lossy(&names);
        held.extend(
            names
                .lines()
                .map(|line| line.strip_prefix("refs/heads/").unwrap_or(line).to_string()),
        );
    }
    Ok(held)
}

/// What [`branches_held`] tells of the main checkout and of every worktree whose record is in
/// `common_dir`, the record `but` left out. What is no folder among the records is none of them.
pub fn branches_held_in_any(common_dir: &Path, but: Option<&Path>) -> io::Result<HashSet<String>> {
    let mut held = branches_held(common_dir)?;
    let records = match std::fs::read_dir(common_dir.join("worktrees")) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(held),
        found => found?,
    };
    for record in records {
        let record = record?;
        if record.file_type()?.is_dir() && but != Some(record.path().as_path()) {
            held.extend(branches_held(&record.path())?);
        }
    }
    Ok(held)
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

    #[test]
    fn an_operation_says_which_branches_it_holds() {
        let folder = tempfile::tempdir().unwrap();
        let git_dir = folder.path();
        assert!(branches_held(git_dir).unwrap().is_empty());
        fs::create_dir(git_dir.join("rebase-merge")).unwrap();
        fs::write(
            git_dir.join("rebase-merge/head-name"),
            "refs/heads/feat/a\n",
        )
        .unwrap();
        fs::write(
            git_dir.join("rebase-merge/update-refs"),
            "refs/heads/feat/b\n1111\n2222\n",
        )
        .unwrap();
        fs::write(git_dir.join("BISECT_START"), "feat/c\n").unwrap();
        let held = branches_held(git_dir).unwrap();
        assert!(
            ["feat/a", "feat/b", "feat/c"]
                .iter()
                .all(|name| held.contains(*name))
        );

        fs::remove_file(git_dir.join("BISECT_START")).unwrap();
        fs::create_dir(git_dir.join("BISECT_START")).unwrap();
        assert!(branches_held(git_dir).is_err(), "it cannot be read");
    }

    #[cfg(unix)]
    #[test]
    fn no_link_is_followed() {
        let (folder, elsewhere) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        fs::create_dir(elsewhere.path().join(".git")).unwrap();
        std::os::unix::fs::symlink(elsewhere.path(), folder.path().join("link")).unwrap();
        assert_eq!(repositories_inside(folder.path(), 9), Ok(vec![]));
    }

    #[test]
    fn a_branch_is_held_in_any_record_and_a_stray_file_is_none() {
        let common = tempfile::tempdir().unwrap();
        let held = |but: Option<&str>| {
            let but = but.map(|record| common.path().join("worktrees").join(record));
            branches_held_in_any(common.path(), but.as_deref())
        };
        assert_eq!(held(None).unwrap(), HashSet::new());

        for record in ["one", "two"] {
            let git_dir = common.path().join("worktrees").join(record);
            fs::create_dir_all(git_dir.join("rebase-merge")).unwrap();
            let name = format!("refs/heads/feat/{record}\n");
            fs::write(git_dir.join("rebase-merge/head-name"), name).unwrap();
        }
        fs::write(common.path().join("worktrees/.DS_Store"), "").unwrap();
        let both = ["feat/one", "feat/two"].map(String::from);
        assert_eq!(held(None).unwrap(), HashSet::from(both));
        assert!(!held(Some("one")).unwrap().contains("feat/one"));

        let unread = common.path().join("worktrees/two/BISECT_START");
        fs::create_dir(unread).unwrap();
        assert!(held(None).is_err());
    }
}
