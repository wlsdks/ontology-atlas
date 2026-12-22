//! Edits `git status` does not show, because Git was told to assume the file unchanged
//! (`git update-index --assume-unchanged`). It does not look at such a file to compare, and still
//! stores it in a commit and writes over it in a reset.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

use super::classify::first_nonempty_line;
use super::runner::{file_names, git_command, run_git};
use crate::coded_error::coded;

/// The files below `pathspec` that Git assumes unchanged and that are not what the index has, one
/// that is gone included. A file left out of the checkout (`--skip-worktree`) is not one: no command
/// here reads or writes it.
///
/// Asked of Git with a copy of the index in which it looks at every file again, so that a filter, a
/// link or a mode counts as it does for a commit, and the person's marks stay.
pub(super) fn unseen_edits(repo_root: &Path, pathspec: &str) -> Result<Vec<Vec<u8>>, String> {
    let list = ["ls-files", "-v", "-z", "--", pathspec];
    let assumed = marked(&file_names(repo_root, &list)?);
    if assumed.is_empty() {
        return Ok(assumed);
    }
    let copy = IndexCopy::of(repo_root)?;
    let answer = |args: &[&str]| {
        git_command(repo_root, args)?
            .env("GIT_INDEX_FILE", &copy.0)
            .output()
            .map_err(|error| coded("git-not-runnable", error))
    };
    // Takes the mark from each file that differs, and ends with 1 over one.
    let looked = answer(&["update-index", "-q", "--really-refresh"])?;
    let listed = answer(&list)?;
    if !matches!(looked.status.code(), Some(0 | 1)) || !listed.status.success() {
        let said = [looked.stderr, listed.stderr].concat();
        let said = first_nonempty_line(&String::from_utf8_lossy(&said));
        return Err(coded("git-command-failed", said.unwrap_or_default()));
    }
    let rows: Vec<_> = listed.stdout.split(|byte| *byte == 0).collect();
    let still = marked(&rows);
    let is_edited = |name: &Vec<u8>| {
        let is_gone =
            fs::symlink_metadata(repo_root.join(super::held_files::path_of(name))).is_err();
        is_gone || still.binary_search(name).is_err()
    };
    Ok(assumed.into_iter().filter(is_edited).collect())
}

/// The names in `rows` of `ls-files -v` that are assumed unchanged and in the checkout, in order.
fn marked(rows: &[impl AsRef<[u8]>]) -> Vec<Vec<u8>> {
    let mut names: Vec<_> = rows
        .iter()
        .filter_map(|row| row.as_ref().strip_prefix(b"h "))
        .map(<[u8]>::to_vec)
        .collect();
    names.sort_unstable();
    names
}

/// The repository's index in a file of its own beside it, taken away when dropped.
struct IndexCopy(PathBuf);

impl IndexCopy {
    fn of(repo_root: &Path) -> Result<Self, String> {
        static MADE: AtomicU32 = AtomicU32::new(0);
        let index = run_git(repo_root, &["rev-parse", "--git-path", "index"])?;
        let index = repo_root.join(index.stdout.trim());
        let made = MADE.fetch_add(1, Ordering::Relaxed);
        let name = format!("index.atlas-{}-{made}", std::process::id());
        let copy = Self(index.with_file_name(name));
        fs::copy(&index, &copy.0)
            .map_err(|error| coded("git-command-failed", format!("index: {error}")))?;
        Ok(copy)
    }
}

impl Drop for IndexCopy {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}
