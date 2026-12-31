//! Whether another worktree has a branch: checked out, or held by a rebase that will give it back.

use std::path::{Path, PathBuf};

use git_calls::branch_checkout::checkout_with;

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
    Ok(checkout_with(top, branch, but).map_err(|_| BranchActFailure::GitStopped)?)
}
