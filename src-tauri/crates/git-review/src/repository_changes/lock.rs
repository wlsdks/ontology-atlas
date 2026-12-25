//! A read beside another Git that is writing.
//!
//! Git holds `index.lock` for as long as a `pre-commit` hook runs, so a commit made elsewhere, or by
//! Atlas itself, covers a read often. The rows are then of a moment that is about to end.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use confined_files::{FileStamp, VaultRoot};
use serde::Serialize;

use crate::runner::run_git;
use atlas_contract::coded_error::coded;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Lock {
    /// In full: a linked worktree's is not in the folder's own `.git`. Atlas never deletes it.
    file: String,
    for_seconds: u64,
}

/// What stood in the worktree's own Git folder at one moment.
struct Moment {
    locked_since: Option<SystemTime>,
    index: Option<FileStamp>,
}

impl Moment {
    fn now(git_dir: &Path) -> Self {
        let locked = fs::symlink_metadata(git_dir.join("index.lock"));
        #[expect(
            clippy::disallowed_methods,
            reason = "Git's own folder of the worktree"
        )]
        let index = VaultRoot::open(git_dir)
            .ok()
            .and_then(|folder| folder.confined_file(Path::new("index")))
            .and_then(|index| index.stamp().ok().flatten());
        Self {
            locked_since: locked
                .ok()
                .map(|lock| lock.modified().unwrap_or_else(|_| SystemTime::now())),
            index,
        }
    }
}

/// What `read` answers, with the lock that stood before or after it. When the index was replaced
/// in between, `read` runs once more, and only a second time like it counts as locked.
pub(super) fn quietly<T>(
    repo_root: &Path,
    read: impl Fn() -> Result<T, String>,
) -> Result<(T, Option<Lock>), String> {
    let git_dir = git_dir(repo_root)?;
    let lock = |since: SystemTime| Lock {
        file: git_dir.join("index.lock").to_string_lossy().into_owned(),
        for_seconds: since.elapsed().unwrap_or_default().as_secs(),
    };
    let mut before = Moment::now(&git_dir);
    let mut is_second = false;
    loop {
        let answer = read()?;
        let after = Moment::now(&git_dir);
        if let Some(since) = after.locked_since.or(before.locked_since) {
            return Ok((answer, Some(lock(since))));
        }
        if after.index == before.index {
            return Ok((answer, None));
        }
        if is_second {
            return Ok((answer, Some(lock(SystemTime::now()))));
        }
        is_second = true;
        before = after;
    }
}

fn git_dir(repo_root: &Path) -> Result<PathBuf, String> {
    let printed = run_git(repo_root, &["rev-parse", "--absolute-git-dir"])?;
    if !printed.success {
        return Err(coded("git-command-failed", printed.stderr));
    }
    Ok(PathBuf::from(printed.stdout.trim_end_matches(['\r', '\n'])))
}
