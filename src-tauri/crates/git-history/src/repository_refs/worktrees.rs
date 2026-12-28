//! The worktrees Git lists, those whose folder is gone included.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use git_calls::worktree_places::{read_admin_file, resolve_as_far_as_it_exists, worktree_folders};
use hardened_git::worktree_listing;

use super::{Asked, ListedWorktree, WorktreeId, refused};
use crate::repo::valid_hash;

pub(super) fn listed(git: &Asked<'_>) -> Result<Vec<ListedWorktree>, String> {
    // `None` is a Git that ran and refused, as an older one does.
    let ask = |args: &[&str]| git.answer(args, None).map_err(Some)?.ok_or(None);
    let listing = worktree_listing(ask, Option::is_none);
    let listing = listing.map_err(|failed| failed.unwrap_or_else(|| refused(&["worktree"])))?;
    let mut worktrees = worktrees_of(&listing, git.repo_root);
    worktrees.sort_by_key(|worktree| !worktree.is_this);
    Ok(worktrees)
}

/// `listing` holds a record for each worktree, whose fields each end with a NUL.
fn worktrees_of(listing: &str, repo_root: &Path) -> Vec<ListedWorktree> {
    let mut listed: Vec<ListedWorktree> = Vec::new();
    let git_folder = git_folder_elsewhere(repo_root);
    let own = confined_files::real_path(repo_root).unwrap_or_else(|_| repo_root.to_path_buf());
    let ids: HashMap<PathBuf, String> = worktree_folders(repo_root).into_iter().collect();
    for record in listing.split("\0\0") {
        let field = |key: &str| {
            let fields = record.split('\0');
            fields
                .filter_map(|field| field.split_once(' '))
                .find_map(|(name, value)| (name == key).then_some(value))
        };
        let is_bare = record.split('\0').any(|field| field == "bare");
        let Some(path) = field("worktree").filter(|_| !is_bare) else {
            continue;
        };
        let place = resolve_as_far_as_it_exists(path);
        let is_this = place == repo_root || Some(place) == git_folder;
        // Git writes `/` on Windows too.
        let folder: PathBuf = if is_this { &own } else { Path::new(path) }
            .components()
            .collect();
        let name = folder.file_name().unwrap_or(folder.as_os_str());
        listed.push(ListedWorktree {
            id: ids
                .get(&resolve_as_far_as_it_exists(path))
                .cloned()
                .map(WorktreeId),
            path: folder.to_string_lossy().into_owned(),
            folder_name: name.to_string_lossy().into_owned(),
            branch: field("branch").map(|full| {
                let short = full.strip_prefix("refs/heads/");
                short.unwrap_or(full).to_string()
            }),
            hash: field("HEAD")
                .filter(|hash| valid_hash(hash) && hash.bytes().any(|digit| digit != b'0'))
                .map(str::to_string),
            is_this,
            is_missing: matches!(folder.try_exists(), Ok(false)),
        });
    }
    listed
}

/// Where the `.git` file of a submodule, or of a repository kept elsewhere, leads. Git lists that folder
/// in place of the worktree's own.
fn git_folder_elsewhere(repo_root: &Path) -> Option<PathBuf> {
    let pointer = read_admin_file(&repo_root.join(".git"))?;
    let folder = repo_root.join(pointer.trim().strip_prefix("gitdir:")?.trim());
    Some(resolve_as_far_as_it_exists(&folder.to_string_lossy()))
}
