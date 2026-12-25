//! The worktrees of a repository as Git lists them, and which of them a folder lies in.

use std::path::{Path, PathBuf};

use git_calls::worktree_places::resolve_as_far_as_it_exists as normalize;

#[derive(Debug, Default, PartialEq, Eq)]
pub struct PorcelainEntry {
    pub path: String,
    pub head: Option<String>,
    pub branch: Option<String>,
    pub bare: bool,
    pub locked: Option<String>,
}

/// Parses `git worktree list --porcelain -z`: NUL-ended fields, an empty field between records.
pub fn parse_porcelain(text: &str) -> Vec<PorcelainEntry> {
    let mut entries = Vec::new();
    let mut current: Option<PorcelainEntry> = None;
    for field in text.split('\0') {
        if field.is_empty() {
            entries.extend(current.take());
            continue;
        }
        let (key, value) = field.split_once(' ').unwrap_or((field, ""));
        if key == "worktree" {
            entries.extend(current.take());
            current = Some(PorcelainEntry {
                path: value.to_string(),
                ..PorcelainEntry::default()
            });
            continue;
        }
        let Some(entry) = current.as_mut() else {
            continue;
        };
        match key {
            "HEAD" => entry.head = Some(value.to_string()),
            "branch" => {
                entry.branch = Some(
                    value
                        .strip_prefix("refs/heads/")
                        .unwrap_or(value)
                        .to_string(),
                );
            }
            "bare" => entry.bare = true,
            "locked" => entry.locked = Some(value.to_string()),
            _ => {}
        }
    }
    entries.extend(current);
    entries
}

/// Git refuses `..` and empty components in a branch name; this keeps the reflog path inside
/// `logs/refs/heads` even for a listing Atlas did not expect.
pub fn is_plain_ref_name(branch: &str) -> bool {
    branch
        .split('/')
        .all(|part| !part.is_empty() && part != "." && part != ".." && !part.contains('\\'))
}

/// The folder of the deepest worktree `folder` lies in. O(worktrees).
pub fn deepest_worktree<'a>(folder: &Path, worktrees: &'a [(PathBuf, String)]) -> Option<&'a Path> {
    worktrees
        .iter()
        .map(|(path, _)| path.as_path())
        .filter(|path| folder.starts_with(path))
        .max_by_key(|path| path.components().count())
}

/// The worktree whose top is `top`. One that only lies around it is another checkout.
pub fn worktree_at(top: &Path, worktrees: &[(PathBuf, String)]) -> Option<String> {
    let top = normalize(&top.to_string_lossy());
    let (_, id) = worktrees.iter().find(|(folder, _)| *folder == top)?;
    Some(id.clone())
}

/// The top of the worktree around the open folder, admitted as Git's own commands admit it.
pub fn open_worktree(vault_path: &str) -> Option<PathBuf> {
    let vault = granted_vault::GrantedVault::named_or_code(vault_path).ok()?;
    git_calls::repo::top_without_git(&vault)
}
