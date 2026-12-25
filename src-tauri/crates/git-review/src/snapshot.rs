//! Sends the commits of a branch.

use act_door::Turn;
use serde::Serialize;
use std::path::Path;

use super::classify::{classified_error_string, classify_git_error, git_error_text};
use super::repo::{
    get_current_branch, get_remote_url, get_upstream_ref, is_head_detached, read_head,
    require_repo_root,
};
use super::repository_commit::running::{Doing, Part};
use super::runner::{GitRun, run_git, run_git_write, run_network_git};
use super::turn::in_turn_on;
use atlas_contract::coded_error::coded;
use granted_vault::GrantedVault;

mod receiving_folder;
#[cfg(test)]
mod tests;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PushOnlyOutcome {
    pushed: bool,
    upstream_set: bool,
    message: Option<String>,
    guidance: Option<String>,
}

/// Push exactly the displayed commit to its displayed branch destination. Files that no commit holds
/// are neither recorded nor sent, and do not stop it. A commit does not wait for it, nor it for a
/// commit: what is sent is named by its hash, and the only setting written is what the branch follows.
#[tauri::command]
pub async fn git_push_only(
    vault_path: String,
    expected_branch: String,
    expected_head: String,
    expected_upstream: Option<String>,
    set_upstream: bool,
) -> Result<PushOnlyOutcome, String> {
    in_turn_on(Part::Remote, vault_path, Doing::Push, move |turn, vault| {
        push_only(
            turn,
            vault,
            &expected_branch,
            &expected_head,
            expected_upstream,
            set_upstream,
        )
    })
    .await
}

pub(super) fn push_only(
    turn: &Turn,
    vault: &GrantedVault,
    expected_branch: &str,
    expected_head: &str,
    expected_upstream: Option<String>,
    set_upstream: bool,
) -> Result<PushOnlyOutcome, String> {
    let repo_root = require_repo_root(vault)?;
    if is_head_detached(&repo_root)?
        || get_current_branch(&repo_root)?.as_deref() != Some(expected_branch)
        || read_head(&repo_root)?.as_deref() != Some(expected_head)
        || get_upstream_ref(&repo_root)? != expected_upstream
    {
        return Err(coded("push-state-changed", ""));
    }

    let (remote, target) =
        push_destination(&repo_root, expected_branch, expected_upstream, set_upstream)?;
    let out = send_commit(turn, &repo_root, expected_head, &remote, &target)?;
    if !out.success {
        let info = classify_git_error(&git_error_text(&out), "push");
        return Ok(PushOnlyOutcome {
            pushed: false,
            upstream_set: false,
            message: Some(classified_error_string(&info)),
            guidance: info.guidance,
        });
    }
    let upstream_set =
        !set_upstream || track_destination(turn, &repo_root, expected_branch, &remote, &target);
    Ok(PushOnlyOutcome {
        pushed: true,
        upstream_set,
        message: (!upstream_set).then(|| coded("push-tracking-not-set", "")),
        guidance: None,
    })
}

/// Where a press sends `branch`: the same name on the remote it follows or, for a first send, on
/// `origin`. A branch made from `origin/main` follows `main`, so sending where it follows would land
/// it there; plain `git push` refuses the same under its default setting.
fn push_destination(
    repo_root: &Path,
    branch: &str,
    upstream: Option<String>,
    set_upstream: bool,
) -> Result<(String, String), String> {
    let same_name = format!("refs/heads/{branch}");
    if let Some(upstream) = upstream {
        let remote = single_git_config(repo_root, &format!("branch.{branch}.remote"))?;
        let target = single_git_config(repo_root, &format!("branch.{branch}.merge"))?;
        let followed = target.strip_prefix("refs/heads/");
        if remote == "." || followed.is_none_or(|name| upstream != format!("{remote}/{name}")) {
            return Err(coded("push-state-changed", ""));
        }
        if target != same_name {
            return Err(coded("push-other-branch", ""));
        }
        return Ok((remote, target));
    }
    if !set_upstream || get_remote_url(repo_root, "origin")?.is_none() {
        return Err(coded("push-no-upstream", ""));
    }
    // Settings without a tracking ref: another destination that was not fetched is not replaced.
    // This same one is left after its remote branch was pruned, and in a single-branch clone.
    for (key, here) in [("remote", "origin"), ("merge", same_name.as_str())] {
        let setting = run_git(
            repo_root,
            &["config", "--get-all", &format!("branch.{branch}.{key}")],
        )?;
        if setting.success && setting.stdout.trim() != here {
            return Err(coded("push-existing-upstream", ""));
        }
        if !setting.success && !setting.stderr.trim().is_empty() {
            return Err(coded("push-state-changed", ""));
        }
    }
    Ok(("origin".to_string(), same_name))
}

/// Sends one commit to one branch of one remote. Both are named outright, so no `push.default`,
/// push refspec, `pushRemote` or later branch switch picks another destination, and mirror and
/// followTags are off so configuration cannot add unrelated refs.
fn send_commit(
    turn: &Turn,
    repo_root: &Path,
    head: &str,
    remote: &str,
    target: &str,
) -> Result<GitRun, String> {
    // Git sends to every configured push URL. Refuse ambiguous destinations before
    // starting so an earlier destination cannot succeed while a later one fails.
    let urls = run_git(repo_root, &["remote", "get-url", "--push", "--all", remote])?;
    if !urls.success || urls.stdout.trim().is_empty() {
        return Err(coded("push-state-changed", ""));
    }
    if urls.stdout.lines().count() != 1 {
        return Err(coded("push-multiple-destinations", ""));
    }
    let url = urls.stdout.trim_end_matches(['\r', '\n']);
    if receiving_folder::came_along(repo_root, url)? {
        return Err(coded("push-into-this-folder", ""));
    }
    let mirror = format!("remote.{remote}.mirror=false");
    let refspec = format!("{head}:{target}");
    run_network_git(
        turn,
        repo_root,
        &[
            "-c",
            &mirror,
            "-c",
            "push.pushOption=",
            "push",
            "--no-follow-tags",
            "--recurse-submodules=no",
            "--",
            remote,
            &refspec,
        ],
    )
}

/// A raw object refspec cannot set tracking with `push -u`, so it is set once the send succeeded.
/// A single-branch clone keeps no tracking ref to point at, so settings that already name the
/// destination count as set.
fn track_destination(
    turn: &Turn,
    repo_root: &Path,
    branch: &str,
    remote: &str,
    target: &str,
) -> bool {
    let named = |key: &str, value: &str| {
        single_git_config(repo_root, &format!("branch.{branch}.{key}"))
            .is_ok_and(|set| set == value)
    };
    if named("remote", remote) && named("merge", target) {
        return true;
    }
    let tracking = format!("refs/remotes/{remote}/{}", &target["refs/heads/".len()..]);
    run_git_write(
        turn,
        repo_root,
        &["branch", "--set-upstream-to", &tracking, branch],
    )
    .is_ok_and(|result| result.success)
}

fn single_git_config(repo_root: &Path, key: &str) -> Result<String, String> {
    let out = run_git(repo_root, &["config", "--get-all", key])?;
    let mut lines = out.stdout.lines();
    let value = lines.next().filter(|line| !line.is_empty());
    match value {
        Some(value) if out.success && lines.next().is_none() => Ok(value.to_string()),
        _ => Err(coded("push-state-changed", "")),
    }
}
