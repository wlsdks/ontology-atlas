#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
use std::path::Path;

use hardened_git::OperationInProgress;
use serde::Serialize;

use super::repo::{
    CheckedOutBranch, checked_out_ref, find_repo_root, get_current_branch, get_head_short_hash,
    get_remote_url, get_upstream_hash, get_upstream_ref, holds_git_data, read_head, unfinished,
    vault_pathspec,
};
use super::runner::run_git;
use git_calls::remote_address::origin_address;
use granted_vault::GrantedVault;
use shown_changes::changes::{get_folder_changes, staged_outside_vault};

#[cfg(test)]
mod tests;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each is one independent fact of the answer the page reads by name"
)]
pub struct GitStatusResult {
    initialized: bool,
    /// Not in a repository's work tree because the folder is Git's own (`repo::holds_git_data`): the
    /// page then offers another folder, and no new repository. Sent only when it is so.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    holds_git_data: bool,
    repo_root: Option<String>,
    pub branch: Option<String>,
    /// `None` means push is unavailable.
    pub upstream: Option<String>,
    changed_count: usize,
    /// Documents in the folder that may be changed or not: only the repository's own config names
    /// the filter that would tell, and Atlas does not start it. None is in `changed_count`, and a
    /// commit is refused while there are any.
    uncompared: Vec<String>,
    /// The snapshot never touches them.
    staged_outside_vault: Vec<String>,
    /// `None` without an upstream. Without these the Push button could only lie.
    pub ahead: Option<usize>,
    /// `None` without an upstream.
    pub behind: Option<usize>,
    /// The commit the upstream stood on at the last fetch.
    #[serde(skip_serializing_if = "Option::is_none")]
    upstream_hash: Option<String>,
    /// The commits `ahead` counts (`@{u}..HEAD`), newest first, so the page can tell each listed
    /// commit by its identity. Repository-wide; at most `AHEAD_IDS_READ`, while `ahead` stays
    /// exact. Absent without an upstream or when git could not list them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) ahead_hashes: Option<Vec<String>>,
    /// More commits are only here than `ahead_hashes` holds; absent with it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) ahead_ids_cut: Option<bool>,
    /// Commits only here that are not merges, repository-wide. With `ahead_in_folder` it says how
    /// many lie outside the folder; a merge changes no folder of its own. Absent with the ids, and
    /// at the repository's root, where nothing is outside the folder.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) ahead_without_merges: Option<usize>,
    /// Of those, the ones that touch the folder, through the pathspec `git_history` lists with;
    /// absent with `ahead_without_merges`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) ahead_in_folder: Option<usize>,
    /// Read locally, never contacting the remote. "No remote", "never pushed" and
    /// "no branch" need different next steps, or connecting a remote overwrites origin.
    pub has_origin: bool,
    /// Absent where a press could not change it as one address (`origin_address`).
    #[serde(skip_serializing_if = "Option::is_none")]
    origin_address: Option<String>,
    /// The address holds a user name or a token, which stays out of `origin_address`. Alone, it may
    /// hold one anywhere, and none of it is told.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    origin_hides_sign_in: bool,
    /// Nothing can be sent until a branch is checked out.
    detached: bool,
    /// `None` before the first commit.
    head_short_hash: Option<String>,
    /// The complete commit identity used to bind a push to the status the person saw.
    head_hash: Option<String>,
    /// The act git is stopped in the middle of (`OperationInProgress::name`), as
    /// `git_repository_changes` answers it too; the screen holds Pull
    /// and Push until it ends.
    pub(super) operation: Option<&'static str>,
}

/// Reports `initialized:false` outside a repo instead of an error, since auto-init is forbidden.
#[tauri::command(async)]
pub fn git_status(vault_path: String) -> Result<GitStatusResult, String> {
    actor_kit::blocking::in_place(|| {
        let vault_dir = GrantedVault::named_or_code(&vault_path)?;
        let Some(repo_root) = find_repo_root(&vault_dir)? else {
            return Ok(GitStatusResult {
                initialized: false,
                holds_git_data: holds_git_data(&vault_dir)?,
                repo_root: None,
                branch: None,
                upstream: None,
                changed_count: 0,
                uncompared: Vec::new(),
                staged_outside_vault: Vec::new(),
                ahead: None,
                behind: None,
                upstream_hash: None,
                ahead_hashes: None,
                ahead_ids_cut: None,
                ahead_without_merges: None,
                ahead_in_folder: None,
                has_origin: false,
                origin_address: None,
                origin_hides_sign_in: false,
                detached: false,
                head_short_hash: None,
                head_hash: None,
                operation: None,
            });
        };
        let pathspec = vault_pathspec(&repo_root, &vault_dir);
        let changes = get_folder_changes(&repo_root, &pathspec)?;
        let staged_outside = staged_outside_vault(&repo_root, &pathspec)?;
        let checked_out = checked_out_ref(&repo_root)?;
        let now = match &checked_out {
            Some(branch) => CheckedOutBranch::read(&repo_root, branch)?,
            None => None,
        };
        // As `get_current_branch` answers, which is asked only where one listing did not tell.
        let branch = match (&checked_out, &now) {
            (Some(full), Some(_)) => {
                Some(full.strip_prefix("refs/heads/").unwrap_or(full).to_string())
            }
            (Some(_), None) => get_current_branch(&repo_root)?,
            (None, _) => Some("HEAD".to_string()),
        };
        let (head_hash, head_short_hash) = match &now {
            Some(now) => (Some(now.head.clone()), Some(now.short_head.clone())),
            None => (read_head(&repo_root)?, get_head_short_hash(&repo_root)?),
        };
        let (upstream, ahead, behind) = match now {
            Some(now) => (now.upstream, now.ahead, now.behind),
            // A branch may follow another before its first commit.
            None => (get_upstream_ref(&repo_root)?, None, None),
        };
        let only_here = read_only_here(&repo_root, &pathspec, ahead);
        let upstream_hash = match ahead {
            Some(_) => get_upstream_hash(&repo_root)?,
            None => None,
        };

        let has_origin = get_remote_url(&repo_root, "origin")?.is_some();
        let origin = if has_origin {
            origin_address(&repo_root)?
        } else {
            None
        };

        Ok(GitStatusResult {
            initialized: true,
            holds_git_data: false,
            repo_root: Some(repo_root.to_string_lossy().into_owned()),
            branch,
            upstream,
            changed_count: changes.rows.len(),
            uncompared: changes.uncompared,
            staged_outside_vault: staged_outside,
            ahead,
            behind,
            upstream_hash,
            ahead_hashes: only_here.hashes,
            ahead_ids_cut: only_here.cut,
            ahead_without_merges: only_here.without_merges,
            ahead_in_folder: only_here.in_folder,
            has_origin,
            origin_hides_sign_in: origin.as_ref().is_some_and(|it| it.hides_sign_in),
            origin_address: origin.and_then(|it| it.address),
            detached: checked_out.is_none(),
            head_short_hash,
            head_hash,
            operation: unfinished(&repo_root)?.map(OperationInProgress::name),
        })
    })
}

/// How many commit ids `ahead_hashes` sends; the counts beside them stay exact.
const AHEAD_IDS_READ: usize = 200;

/// The commits on this branch the upstream lacks.
const AHEAD_RANGE: &str = "@{upstream}..HEAD";

/// The commits only here, read for the page: their ids, and how many of the non-merge ones touch
/// the folder. Every field `None` when `ahead` is unknown.
#[derive(Debug, Default)]
struct OnlyHere {
    hashes: Option<Vec<String>>,
    cut: Option<bool>,
    without_merges: Option<usize>,
    in_folder: Option<usize>,
}

/// Reads nothing when `ahead` is 0 or unknown, and no folder count at the repository's root.
///
/// Complexity: at most three `git rev-list` walks of the range, the ids bounded by the cap.
fn read_only_here(repo_root: &Path, pathspec: &str, ahead: Option<usize>) -> OnlyHere {
    let Some(ahead) = ahead else {
        return OnlyHere::default();
    };
    let (hashes, cut) = if ahead == 0 {
        (Vec::new(), false)
    } else {
        match range_hashes(repo_root, AHEAD_RANGE, AHEAD_IDS_READ) {
            Some(read) => read,
            None => return OnlyHere::default(),
        }
    };
    let (without_merges, in_folder) = if pathspec == "." {
        (None, None)
    } else if ahead == 0 {
        (Some(0), Some(0))
    } else {
        (
            count_without_merges(repo_root, None),
            count_without_merges(repo_root, Some(pathspec)),
        )
    };
    OnlyHere {
        hashes: Some(hashes),
        cut: Some(cut),
        without_merges,
        in_folder,
    }
}

/// The non-merge commits in `AHEAD_RANGE`, those touching `pathspec` when given. Full history, so
/// a commit on a merged branch counts even when that branch's later commits undo it. A broken or
/// vanished upstream, or a branch with no commit yet, is `None`.
fn count_without_merges(repo_root: &Path, pathspec: Option<&str>) -> Option<usize> {
    let mut args = vec![
        "rev-list",
        "--count",
        "--no-merges",
        "--full-history",
        AHEAD_RANGE,
        "--",
    ];
    args.extend(pathspec);
    let out = run_git(repo_root, &args).ok()?;
    if !out.success {
        return None;
    }
    out.stdout.trim().parse().ok()
}

/// The full ids in `range`, newest first, at most `cap`, and whether more exist: one more than
/// the cap is read to know. No pathspec: the page tells each commit of its folder's list by them.
/// A broken or vanished upstream is `None`, never an empty list, which would claim every listed
/// commit is pushed.
fn range_hashes(repo_root: &Path, range: &str, cap: usize) -> Option<(Vec<String>, bool)> {
    let max_count = format!("--max-count={}", cap + 1);
    let out = run_git(repo_root, &["rev-list", &max_count, range, "--"]).ok()?;
    if !out.success {
        return None;
    }
    let mut hashes: Vec<String> = out
        .stdout
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(str::to_string)
        .collect();
    let cut = hashes.len() > cap;
    hashes.truncate(cap);
    Some((hashes, cut))
}
