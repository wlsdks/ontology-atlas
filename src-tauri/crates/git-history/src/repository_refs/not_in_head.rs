//! How much a ref holds that is not checked out.

use std::time::Duration;

use atlas_contract::coded_error::coded;
use atlas_contract::{Budget, Count};
use granted_vault::GrantedVault;

use super::{Asked, refused};
use crate::repo::{find_repo_root, read_head, valid_hash};

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum NotInHead {
    Counted(Count),
    /// Git took longer than `limit`, or `HEAD` has no commit yet.
    Uncounted,
    NoRepository,
}

pub(crate) fn commits_not_in_head(
    vault: &GrantedVault,
    hash: &str,
    budget: &Budget,
    limit: Duration,
) -> Result<NotInHead, String> {
    let Some(repo_root) = find_repo_root(vault)? else {
        return Ok(NotInHead::NoRepository);
    };
    if !valid_hash(hash) {
        return Err(coded("git-command-failed", "not a commit"));
    }
    let Some(head) = read_head(&repo_root)? else {
        return Ok(NotInHead::Uncounted);
    };
    let git = Asked {
        repo_root: &repo_root,
        budget,
    };
    let (commit, not_head) = (format!("{hash}^{{commit}}"), format!("^{head}"));
    let args = [
        "rev-list",
        "--count",
        "--end-of-options",
        &commit,
        &not_head,
        "--",
    ];
    let printed = match git.answer(&args, Some(limit)) {
        Err(error) if error.starts_with("git-read-timeout") => return Ok(NotInHead::Uncounted),
        answer => answer?.ok_or_else(|| refused(&args))?,
    };
    let count = printed.trim().parse().map_err(|_| refused(&args))?;
    Ok(NotInHead::Counted(Count::of(count)))
}
