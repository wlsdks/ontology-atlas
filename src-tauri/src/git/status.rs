use serde::Serialize;

use super::changes::{find_staged_outside_vault, get_full_porcelain_status, get_porcelain_status};
use super::repo::{
    divergence_counts, find_repo_root, get_current_branch, get_head_hash, get_head_short_hash,
    get_remote_url, get_upstream_ref, is_head_detached, operation_in_progress, vault_pathspec,
};
use super::runner::{run_git, validate_vault_dir};

#[cfg(test)]
mod tests;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStatusResult {
    initialized: bool,
    repo_root: Option<String>,
    pub(super) branch: Option<String>,
    /// `None` means push is unavailable.
    pub(super) upstream: Option<String>,
    changed_count: usize,
    /// The snapshot never touches them.
    staged_outside_vault: Vec<String>,
    /// `None` without an upstream. Without these the Push button could only lie.
    pub(super) ahead: Option<usize>,
    /// `None` without an upstream.
    pub(super) behind: Option<usize>,
    /// The commits `ahead` counts (`@{u}..HEAD`), newest first, so the page can tell each listed
    /// commit by its identity. Repository-wide; at most `RANGE_HASHES_READ`, while `ahead` stays
    /// exact. Absent without an upstream or when git could not list them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) ahead_hashes: Option<Vec<String>>,
    /// Commits only here that are not merges, repository-wide. With `ahead_in_folder` it says how
    /// many lie outside the folder; a merge changes no folder of its own. Absent with the ids.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) ahead_without_merges: Option<usize>,
    /// Of those, the ones that touch the folder, through the pathspec `git_history` lists with, so
    /// the page needs no list of its own to know it. Absent with the ids.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) ahead_in_folder: Option<usize>,
    /// Read locally, never contacting the remote. "No remote", "never pushed" and
    /// "no branch" need different next steps, or connecting a remote overwrites origin.
    pub(super) has_origin: bool,
    /// Nothing can be sent until a branch is checked out.
    detached: bool,
    /// `None` before the first commit.
    head_short_hash: Option<String>,
    /// The complete commit identity used to bind a push to the status the person saw.
    head_hash: Option<String>,
    /// `"merge"` or `"rebase"` while git is stopped in the middle of one; the screen holds
    /// Commit, Pull and Push until it is finished in a terminal.
    pub(super) operation: Option<&'static str>,
}

/// Reports `initialized:false` outside a repo instead of an error, since auto-init is forbidden.
#[tauri::command(async)]
pub fn git_status(vault_path: String) -> Result<GitStatusResult, String> {
    let vault_dir = validate_vault_dir(&vault_path)?;
    let Some(repo_root) = find_repo_root(&vault_dir)? else {
        return Ok(GitStatusResult {
            initialized: false,
            repo_root: None,
            branch: None,
            upstream: None,
            changed_count: 0,
            staged_outside_vault: Vec::new(),
            ahead: None,
            behind: None,
            ahead_hashes: None,
            ahead_without_merges: None,
            ahead_in_folder: None,
            has_origin: false,
            detached: false,
            head_short_hash: None,
            head_hash: None,
            operation: None,
        });
    };
    let pathspec = vault_pathspec(&repo_root, &vault_dir);
    let rows = get_porcelain_status(&repo_root, &pathspec)?;
    let full_rows = get_full_porcelain_status(&repo_root);
    let staged_outside = find_staged_outside_vault(&full_rows, &pathspec);
    let upstream = get_upstream_ref(&repo_root);
    let (ahead, behind) = match upstream.as_deref() {
        Some(_) => divergence_counts(&repo_root),
        None => (None, None),
    };
    let (ahead_hashes, ahead_without_merges, ahead_in_folder) = match upstream.as_deref() {
        Some(_) => (
            range_hashes(&repo_root, AHEAD_RANGE),
            count_without_merges(&repo_root, None),
            count_without_merges(&repo_root, Some(&pathspec)),
        ),
        None => (None, None, None),
    };

    Ok(GitStatusResult {
        initialized: true,
        repo_root: Some(repo_root.to_string_lossy().into_owned()),
        branch: get_current_branch(&repo_root),
        upstream,
        changed_count: rows.len(),
        staged_outside_vault: staged_outside,
        ahead,
        behind,
        ahead_hashes,
        ahead_without_merges,
        ahead_in_folder,
        has_origin: get_remote_url(&repo_root, "origin").is_some(),
        detached: is_head_detached(&repo_root),
        head_short_hash: get_head_short_hash(&repo_root),
        head_hash: get_head_hash(&repo_root),
        operation: operation_in_progress(&repo_root),
    })
}

/// How many commit ids `ahead_hashes` sends; the counts beside them stay exact.
const RANGE_HASHES_READ: usize = 200;

/// The commits on this branch the upstream lacks.
const AHEAD_RANGE: &str = "@{upstream}..HEAD";

/// The non-merge commits in `AHEAD_RANGE`, those touching `pathspec` when given. A broken or
/// vanished upstream, or a branch with no commit yet, is `None`.
fn count_without_merges(repo_root: &std::path::Path, pathspec: Option<&str>) -> Option<usize> {
    let mut args = vec!["rev-list", "--count", "--no-merges", AHEAD_RANGE, "--"];
    args.extend(pathspec);
    let out = run_git(repo_root, &args).ok()?;
    if !out.success {
        return None;
    }
    out.stdout.trim().parse().ok()
}

/// The full ids in `range`, newest first, at most `RANGE_HASHES_READ`. No pathspec: the page
/// tells each commit of its folder's list by them. A broken or vanished upstream is `None`, never
/// an empty list, which would claim every listed commit is pushed.
///
/// Complexity: one `git rev-list` walk of the range, output bounded by the cap.
fn range_hashes(repo_root: &std::path::Path, range: &str) -> Option<Vec<String>> {
    range_hashes_capped(repo_root, range, RANGE_HASHES_READ)
}

fn range_hashes_capped(
    repo_root: &std::path::Path,
    range: &str,
    cap: usize,
) -> Option<Vec<String>> {
    let max_count = format!("--max-count={cap}");
    let out = run_git(repo_root, &["rev-list", &max_count, range, "--"]).ok()?;
    if !out.success {
        return None;
    }
    Some(
        out.stdout
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty())
            .map(str::to_string)
            .collect(),
    )
}
