//! Which worktree has a branch: checked out, or held by a rebase that will give it back.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use atlas_contract::coded_error::coded;
use hardened_git::{branches_held, worktree_listing};

use crate::runner::{LocalReadFailure, lone_local_git_read};
use crate::worktree_places::checkout_dir;

struct Checkout {
    folder: PathBuf,
    branch: Option<String>,
}

fn checkouts(top: &Path) -> Result<Vec<Checkout>, String> {
    let ask = |args: &[&str]| lone_local_git_read(top, args);
    let listing = worktree_listing(ask, LocalReadFailure::is_refusal)
        .map_err(|_| coded("git-command-failed", "git worktree list"))?;
    let of = |worktree: &str| {
        let mut lines = worktree.split('\0').filter(|line| !line.is_empty());
        let folder = lines.next()?.strip_prefix("worktree ")?;
        let branch = lines.find_map(|line| line.strip_prefix("branch refs/heads/"));
        Some(Checkout {
            folder: folder.into(),
            branch: branch.map(str::to_string),
        })
    };
    Ok(listing.split("\0\0").filter_map(of).collect())
}

/// The checkout that has `branch`, the main one included; `but` is not asked, nor has it to be there.
pub fn checkout_with(
    top: &Path,
    branch: &str,
    but: Option<&Path>,
) -> Result<Option<PathBuf>, String> {
    for Checkout {
        folder,
        branch: open,
    } in checkouts(top)?
    {
        if but.is_some_and(|but| confined_files::is_same_folder(&folder, but) || folder == but) {
            continue;
        }
        if open.as_deref() == Some(branch) || held_in(&folder)?.contains(branch) {
            return Ok(Some(folder));
        }
    }
    Ok(None)
}

/// Every branch some checkout has, the main one included, with the folder of one that does.
pub fn branches_in_use(top: &Path) -> Result<HashMap<String, PathBuf>, String> {
    let mut in_use = HashMap::new();
    for Checkout { folder, branch } in checkouts(top)? {
        for branch in branch.into_iter().chain(held_in(&folder)?) {
            in_use.entry(branch).or_insert_with(|| folder.clone());
        }
    }
    Ok(in_use)
}

/// Git lists the worktree without a branch until the rebase in it ends.
fn held_in(folder: &Path) -> Result<HashSet<String>, String> {
    let Some(git_dir) = checkout_dir(folder) else {
        return Ok(HashSet::new());
    };
    branches_held(&git_dir).map_err(|error| coded("git-command-failed", error))
}
