//! What stands where a removal or a Put back worked, read again after a run that did not say.

use std::io::ErrorKind;
use std::path::Path;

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
