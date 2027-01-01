//! Whether the Git folder a checkout uses is the repository's own.

use std::fs;
use std::path::{Path, PathBuf};

use crate::repository_files::pointed_path;

/// The folders that decide what the settings of a checkout say.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CheckoutFolders {
    /// The checkout's own, with the settings of this checkout alone.
    pub git_dir: PathBuf,
    /// The one that all checkouts of the repository share.
    pub common_dir: PathBuf,
    /// The `.git` that named them, where there is one.
    pub dot_git: Option<PathBuf>,
}

impl CheckoutFolders {
    /// Any folder can name a repository's as the one it shares and add settings of its own. Only a
    /// folder that the repository keeps for this very checkout speaks for the repository.
    pub fn are_of_one_repository(&self) -> bool {
        let real = |path: &Path| fs::canonicalize(path).ok();
        let (Some(git_dir), Some(common)) = (real(&self.git_dir), real(&self.common_dir)) else {
            return false;
        };
        git_dir == common
            || git_dir.parent() == Some(&common.join("worktrees"))
                && self
                    .dot_git
                    .as_deref()
                    .is_some_and(|dot_git| names_back(&git_dir, dot_git))
    }
}

/// Whether the checkout that `git_dir` is kept for is the one with this `.git`.
fn names_back(git_dir: &Path, dot_git: &Path) -> bool {
    let record = git_dir.join("gitdir");
    let is_plain = |path: &Path| fs::symlink_metadata(path).is_ok_and(|found| found.is_file());
    if !is_plain(&record) || !is_plain(dot_git) {
        return false;
    }
    let named = pointed_path(&record, "", git_dir).and_then(|named| fs::canonicalize(named).ok());
    named.is_some_and(|named| fs::canonicalize(dot_git).is_ok_and(|dot_git| dot_git == named))
}
