//! The files Git follows in the asked worktree now.

use std::path::Path;

use crate::compositions::tickets::git_reads;

/// By their names from the top of the repository, in order.
pub(crate) struct FilesNow(Vec<String>);

impl FilesNow {
    /// Read from the index: a move is known there once it is staged, as the map may tell of it before its
    /// commit. `None` where Git does not tell.
    pub(crate) fn of(top: &Path) -> Option<Self> {
        let mut files = git_reads::files_followed(top)?;
        files.sort_unstable();
        Some(Self(files))
    }

    pub(super) fn has(&self, path: &str) -> bool {
        self.0
            .binary_search_by(|file| file.as_str().cmp(path))
            .is_ok()
    }

    pub(super) fn has_below(&self, folder: &str) -> bool {
        let from = format!("{folder}/");
        let at = self.0.partition_point(|file| *file < from);
        self.0.get(at).is_some_and(|file| file.starts_with(&from))
    }
}
