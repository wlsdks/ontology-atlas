//! What stands where a removal or a Put back worked, read again after a run that did not say.

use std::io::ErrorKind;
use std::path::Path;

use super::plan::{FilesNow, WorktreeTarget};
use agents_at_work::worktrees_listed::parse_porcelain;
use git_calls::runner::lone_local_git_read;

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

/// What stands of a worktree. Git drops its record even when it could not delete every file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum WorktreeNow {
    /// Neither the folder nor Git's record of it.
    Gone,
    /// With the branch it is on.
    Stands(Option<String>),
    /// The folder, or part of it, where Git knows no worktree any more.
    FolderOnly,
    /// Files of its commit are missing, and nothing tells whether Git or somebody else deleted them.
    InPart,
    /// Git's record alone.
    RecordOnly,
    Unread,
}

impl WorktreeNow {
    pub(super) fn read(root: &Path, worktree: &WorktreeTarget) -> Self {
        let asked = ["worktree", "list", "--porcelain", "-z"];
        let Ok(listed) = lone_local_git_read(root, &asked) else {
            return Self::Unread;
        };
        let recorded = parse_porcelain(&listed)
            .into_iter()
            .find(|entry| entry.path == worktree.arg());
        let is_there = match std::fs::symlink_metadata(&worktree.path) {
            Ok(_) => true,
            Err(error) if error.kind() == ErrorKind::NotFound => false,
            Err(_) => return Self::Unread,
        };
        match (recorded, is_there) {
            (None, false) => Self::Gone,
            (None, true) => Self::FolderOnly,
            (Some(_), false) => Self::RecordOnly,
            (Some(entry), true) => match FilesNow::read(&worktree.path) {
                Some(files) if files.is_missing_any => Self::InPart,
                Some(_) => Self::Stands(entry.branch),
                None => Self::Unread,
            },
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
    use git_calls::changed::{Changed, changed};

    #[test]
    fn a_branch_under_the_name_is_not_the_branch() {
        let folder = crate::test_folder::TestFolder::canonical("cleanup-branch-now");
        let turn = crate::test_git::a_turn();
        let git = |args: &[&str]| assert_eq!(changed(&turn, &folder, args, || ()), Changed::Done);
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
