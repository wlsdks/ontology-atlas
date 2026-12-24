//! What stands where a removal or a Put back worked, read again after a run that did not say.

use std::io::ErrorKind;
use std::path::Path;

use super::plan::WorktreeTarget;
use crate::git::lone_local_git_read;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum BranchNow {
    Free,
    At(String),
    Unread,
}

impl BranchNow {
    pub(super) fn read(root: &Path, name: &str) -> Self {
        let reference = format!("refs/heads/{name}");
        // The pattern also takes every branch under `<name>/`.
        let asked = [
            "for-each-ref",
            "--format=%(refname) %(objectname)",
            &reference,
        ];
        let Ok(listed) = lone_local_git_read(root, &asked) else {
            return Self::Unread;
        };
        listed
            .lines()
            .filter_map(|line| line.split_once(' '))
            .find(|(found, _)| *found == reference)
            .map_or(Self::Free, |(_, sha)| Self::At(sha.to_string()))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum FolderNow {
    Free,
    Taken,
    Unread,
}

impl FolderNow {
    pub(super) fn read(path: &Path) -> Self {
        match std::fs::symlink_metadata(path) {
            Ok(_) => Self::Taken,
            Err(error) if error.kind() == ErrorKind::NotFound => Self::Free,
            Err(_) => Self::Unread,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum WorktreeNow {
    /// Neither the folder nor Git's record of it.
    Gone,
    Stands,
    /// One without the other, or one that could not be read. Git drops its record even when it
    /// could not delete every file.
    Between,
}

impl WorktreeNow {
    pub(super) fn read(root: &Path, worktree: &WorktreeTarget) -> Self {
        let asked = ["worktree", "list", "--porcelain", "-z"];
        let Ok(listed) = lone_local_git_read(root, &asked) else {
            return Self::Between;
        };
        let line = format!("worktree {}", worktree.arg());
        let is_recorded = listed.split('\0').any(|part| part == line);
        match (is_recorded, FolderNow::read(&worktree.path)) {
            (false, FolderNow::Free) => Self::Gone,
            (true, FolderNow::Taken) => Self::Stands,
            _ => Self::Between,
        }
    }
}

/// What the disk that holds the repository still takes.
pub(super) fn free_bytes(root: &Path) -> Option<u64> {
    let stats = rustix::fs::statvfs(root).ok()?;
    Some(stats.f_bavail.saturating_mul(stats.f_frsize))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::{Changed, changed};

    #[test]
    fn a_branch_under_the_name_is_not_the_branch() {
        let folder = crate::test_folder::TestFolder::canonical("cleanup-branch-now");
        let git = |args: &[&str]| assert_eq!(changed(&folder, args, || ()), Changed::Done);
        git(&["init", "-q", "-b", "main"]);
        git(&["config", "user.email", "test@example.invalid"]);
        git(&["config", "user.name", "atlas test"]);
        git(&["commit", "-q", "--allow-empty", "-m", "start"]);
        git(&["branch", "feat/under"]);
        assert_eq!(BranchNow::read(&folder, "feat"), BranchNow::Free);
        let BranchNow::At(sha) = BranchNow::read(&folder, "feat/under") else {
            panic!("the branch is there")
        };
        assert_eq!(sha.len(), 40);
    }
}
