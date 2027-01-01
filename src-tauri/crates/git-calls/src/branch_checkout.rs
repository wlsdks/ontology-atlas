//! Which worktree has a branch: checked out, or held by a rebase that will give it back.

use std::collections::{HashMap, HashSet};
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use atlas_contract::coded_error::coded;
use hardened_git::{branches_held, worktree_listing};

use crate::runner::{LocalReadFailure, lone_local_git_read};
use crate::worktree_places::{common_dir, read_admin_file};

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
    let is_asked = |folder: &Path| {
        !but.is_some_and(|but| confined_files::is_same_folder(folder, but) || folder == but)
    };
    let checkouts = checkouts(top)?;
    let open = (checkouts.iter())
        .find(|it| it.branch.as_deref() == Some(branch) && is_asked(&it.folder))
        .map(|it| it.folder.clone());
    if open.is_some() {
        return Ok(open);
    }
    let held = held(top, &checkouts)?.into_iter();
    Ok(held
        .filter(|(_, names)| names.contains(branch))
        .map(|(folder, _)| folder)
        .find(|folder| is_asked(folder)))
}

/// Every branch some checkout has, the main one included, with the folder of one that does.
pub fn branches_in_use(top: &Path) -> Result<HashMap<String, PathBuf>, String> {
    let checkouts = checkouts(top)?;
    let mut in_use = HashMap::new();
    for (folder, names) in held(top, &checkouts)? {
        in_use.extend(names.into_iter().map(|name| (name, folder.clone())));
    }
    for Checkout { folder, branch } in checkouts {
        in_use.extend(branch.map(|branch| (branch, folder)));
    }
    Ok(in_use)
}

/// What an unfinished rebase or bisect holds in each checkout, which Git lists without a branch until it
/// ends. It is written in the common Git folder, so that a checkout whose folder is away tells it too.
fn held(top: &Path, checkouts: &[Checkout]) -> Result<Vec<(PathBuf, HashSet<String>)>, String> {
    let unread = |error: std::io::Error| coded("git-command-failed", error);
    let common = common_folder(top)
        .ok_or_else(|| coded("git-command-failed", "the folder of Git was not found"))?;
    let main = checkouts.first().map_or(top, |it| &it.folder);
    let mut held = vec![(main.to_path_buf(), branches_held(&common).map_err(unread)?)];
    let records = match std::fs::read_dir(common.join("worktrees")) {
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(held),
        found => found.map_err(unread)?,
    };
    for record in records {
        let record = record.map_err(unread)?;
        if record.file_type().map_err(unread)?.is_dir() {
            let names = branches_held(&record.path()).map_err(unread)?;
            if !names.is_empty() {
                held.push((folder_of(&record.path()), names));
            }
        }
    }
    Ok(held)
}

/// The folder whose `.git` file the record names, or the record where it names none.
fn folder_of(record: &Path) -> PathBuf {
    let dot_git = read_admin_file(&record.join("gitdir"));
    let dot_git = dot_git.map(|text| record.join(text.trim()));
    let folder = dot_git.as_deref().and_then(Path::parent);
    folder.unwrap_or(record).to_path_buf()
}

/// Where the records of all the checkouts lie. A submodule's `.git` file leads there at once.
fn common_folder(top: &Path) -> Option<PathBuf> {
    common_dir(top).or_else(|| {
        let dot_git = top.join(".git");
        let pointer = read_admin_file(&dot_git);
        let named = pointer.as_deref().map(str::trim);
        let folder = match named.and_then(|text| text.strip_prefix("gitdir:")) {
            Some(named) => top.join(named.trim()),
            None => dot_git,
        };
        folder.join("HEAD").is_file().then_some(folder)
    })
}
