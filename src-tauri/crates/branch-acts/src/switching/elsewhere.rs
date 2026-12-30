//! Whether another worktree has a branch: checked out, or held by a rebase that will give it back.

use std::path::{Path, PathBuf};

use git_calls::runner::{LocalReadFailure, lone_local_git_read};
use git_calls::worktree_places::checkout_dir;
use hardened_git::{branches_held, worktree_listing};

use crate::act_failure::BranchActFailure;
use crate::refusal::{BranchRefusal, Halted};

pub(crate) fn require_not_open(top: &Path, branch: &str) -> Result<(), Halted> {
    match opened_in(top, branch, Some(top))? {
        None => Ok(()),
        Some(folder) => Err(BranchRefusal::OpenElsewhere {
            branch: branch.to_string(),
            folder: folder.to_string_lossy().into_owned(),
        }
        .into()),
    }
}

/// The checkout that has `branch`, the main one included; `but` is not asked, nor has it to be there.
pub(crate) fn opened_in(
    top: &Path,
    branch: &str,
    but: Option<&Path>,
) -> Result<Option<PathBuf>, Halted> {
    let ask = |args: &[&str]| lone_local_git_read(top, args);
    let listing = worktree_listing(ask, LocalReadFailure::is_refusal)
        .map_err(|_| BranchActFailure::GitStopped)?;
    let checked_out = format!("branch refs/heads/{branch}");
    for worktree in listing.split("\0\0") {
        let mut lines = worktree.split('\0').filter(|line| !line.is_empty());
        let Some(folder) = lines.next().and_then(|line| line.strip_prefix("worktree ")) else {
            continue;
        };
        let folder = PathBuf::from(folder);
        if but.is_some_and(|but| confined_files::is_same_folder(&folder, but) || folder == but) {
            continue;
        }
        let has_it = lines.any(|line| line == checked_out);
        if has_it || is_held(&folder, branch)? {
            return Ok(Some(folder));
        }
    }
    Ok(None)
}

/// Git lists the worktree without a branch until the rebase in it ends.
fn is_held(folder: &Path, branch: &str) -> Result<bool, Halted> {
    let Some(git_dir) = checkout_dir(folder) else {
        return Ok(false);
    };
    let held = branches_held(&git_dir).map_err(|_| BranchActFailure::GitStopped)?;
    Ok(held.contains(branch))
}
