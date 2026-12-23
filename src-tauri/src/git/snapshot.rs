#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
use serde::Serialize;
use std::path::Path;

use super::changes::{
    ChangeEntry, SnapshotCounts, build_change_summary, build_commit_message, count_by_status,
    find_staged_outside_vault, format_snapshot_summary, get_full_porcelain_status,
    get_porcelain_status,
};
use super::classify::{classified_error_string, classify_git_error, git_error_text};
use super::document::withheld::GuardedChange;
use super::held_files::{HeldFiles, readable};
use super::repo::{
    get_current_branch, get_head_hash, get_remote_url, get_upstream_ref, is_head_detached,
    require_repo_root, vault_pathspec,
};
use super::runner::{
    GitRun, file_names, filtered_files, named_in_refusal, refuse_filtered, run_git,
    run_git_with_deadline, run_git_write, run_network_git, validate_vault_dir,
};
use super::unseen_edits::unseen_edits;
use crate::coded_error::coded;

/// The snapshot commit runs the person's own hooks, which may lint or test for minutes. Past this
/// it is stopped with every process it started, and the person is told Git did not finish in time.
#[cfg(not(test))]
const SNAPSHOT_COMMIT_DEADLINE: std::time::Duration = std::time::Duration::from_secs(300);
#[cfg(test)]
const SNAPSHOT_COMMIT_DEADLINE: std::time::Duration = std::time::Duration::from_secs(10);

#[cfg(test)]
mod tests;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PushOutcome {
    pushed: bool,
    remote_url: Option<String>,
    message: Option<String>,
    guidance: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PushOnlyOutcome {
    pushed: bool,
    upstream_set: bool,
    message: Option<String>,
    guidance: Option<String>,
}

/// Push exactly the displayed commit to its displayed branch destination, without recording files.
#[tauri::command(async)]
pub fn git_push_only(
    vault_path: String,
    expected_branch: String,
    expected_head: String,
    expected_upstream: Option<String>,
    set_upstream: bool,
) -> Result<PushOnlyOutcome, String> {
    crate::blocking::in_place(|| {
        let vault_dir = validate_vault_dir(&vault_path)?;
        let repo_root = require_repo_root(&vault_dir)?;
        let pathspec = vault_pathspec(&repo_root, &vault_dir);
        if is_head_detached(&repo_root)?
            || get_current_branch(&repo_root)?.as_deref() != Some(expected_branch.as_str())
            || get_head_hash(&repo_root)?.as_deref() != Some(expected_head.as_str())
            || get_upstream_ref(&repo_root)? != expected_upstream
        {
            return Err(coded("push-state-changed", ""));
        }
        if !get_porcelain_status(&repo_root, &pathspec)?.is_empty() {
            return Err(coded("push-folder-changed", ""));
        }

        let (remote, target) = push_destination(
            &repo_root,
            &expected_branch,
            expected_upstream,
            set_upstream,
        )?;
        let out = send_commit(&repo_root, &expected_head, &remote, &target)?;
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
            !set_upstream || track_destination(&repo_root, &expected_branch, &remote, &target);
        Ok(PushOnlyOutcome {
            pushed: true,
            upstream_set,
            message: (!upstream_set).then(|| coded("push-tracking-not-set", "")),
            guidance: None,
        })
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
fn send_commit(repo_root: &Path, head: &str, remote: &str, target: &str) -> Result<GitRun, String> {
    // Git sends to every configured push URL. Refuse ambiguous destinations before
    // starting so an earlier destination cannot succeed while a later one fails.
    let urls = run_git(repo_root, &["remote", "get-url", "--push", "--all", remote])?;
    if !urls.success || urls.stdout.trim().is_empty() {
        return Err(coded("push-state-changed", ""));
    }
    if urls.stdout.lines().count() != 1 {
        return Err(coded("push-multiple-destinations", ""));
    }
    let mirror = format!("remote.{remote}.mirror=false");
    let refspec = format!("{head}:{target}");
    run_network_git(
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
fn track_destination(repo_root: &Path, branch: &str, remote: &str, target: &str) -> bool {
    let named = |key: &str, value: &str| {
        single_git_config(repo_root, &format!("branch.{branch}.{key}"))
            .is_ok_and(|set| set == value)
    };
    if named("remote", remote) && named("merge", target) {
        return true;
    }
    let tracking = format!("refs/remotes/{remote}/{}", &target["refs/heads/".len()..]);
    run_git_write(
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

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitSnapshotResult {
    committed: bool,
    /// "no-changes" or null (committed).
    reason: Option<String>,
    commit_hash: Option<String>,
    subject: Option<String>,
    summary: Option<String>,
    counts: SnapshotCounts,
    files: Vec<ChangeEntry>,
    staged_outside_vault: Vec<String>,
    /// Only when push was requested.
    push: Option<PushOutcome>,
}

/// Refuses when a file below `pathspec` was taken out of Git and is still on this computer
/// (`git rm --cached`). `git commit -- <pathspec>` reads each file of the last commit from the disk
/// again, ignored or not, so it would record the text the person just took out. Only a commit of the
/// index alone records such a removal, and that is a terminal's.
fn refuse_removed_but_kept(repo_root: &Path, pathspec: &str) -> Result<(), String> {
    let removed = file_names(
        repo_root,
        &[
            "diff",
            "--cached",
            "--name-only",
            "-z",
            // Beside a new file with the same text, Git calls the removal a rename.
            "--no-renames",
            "--diff-filter=D",
            "--ignore-submodules=none",
            "--",
            pathspec,
        ],
    )?;
    let held = HeldFiles::of(repo_root);
    let mut kept = Vec::new();
    for name in removed {
        let path = held.path(&name);
        let stands = std::fs::symlink_metadata(&path).is_ok_and(|stands| {
            // Of a folder in a file's place Git commits nothing under that name, unless it is a
            // repository.
            !stands.is_dir() || path.join(".git").exists()
        });
        // On a disk that folds letter case the old name still finds a file that was only renamed.
        if stands && !held.holds(&name)? {
            kept.push(readable(&name));
        }
    }
    if kept.is_empty() {
        return Ok(());
    }
    Err(coded("commit-removed-kept", named_in_refusal(&kept)))
}

/// Refuses when a file below `pathspec` has an edit Git was told not to show. The commit reads every
/// file again, so it would record text the person was not shown.
fn refuse_unseen_edits(repo_root: &Path, pathspec: &str) -> Result<(), String> {
    let edited = unseen_edits(repo_root, pathspec)?;
    if edited.is_empty() {
        return Ok(());
    }
    let names: Vec<_> = edited.iter().map(|name| readable(name)).collect();
    Err(coded("commit-unseen-edits", named_in_refusal(&names)))
}

/// Adds and commits only the vault scope. No changes is `reason:"no-changes"` and
/// a requested push still goes. `set_upstream` is the explicit "send this branch"
/// press and is never implied by `push`. Refused whole when one of the changed documents passes
/// through a filter only the repository's own config names: Atlas does not start it, and what it
/// encrypts would be stored, and then sent, as plain text. Refused whole as well over a file taken
/// out of Git and kept on this computer ([`refuse_removed_but_kept`]) and over an edit Git was told
/// not to show ([`refuse_unseen_edits`]).
#[tauri::command(async)]
pub fn git_snapshot(
    vault_path: String,
    message: Option<String>,
    push: Option<bool>,
    set_upstream: Option<bool>,
) -> Result<GitSnapshotResult, String> {
    crate::blocking::in_place(|| {
        let vault_dir = validate_vault_dir(&vault_path)?;
        let repo_root = require_repo_root(&vault_dir)?;
        let pathspec = vault_pathspec(&repo_root, &vault_dir);
        let set_upstream = set_upstream.unwrap_or(false);

        // The whole folder or nothing: leaving these out would record a step the person did not ask
        // for. Before the `add` below, so a refused press leaves the index as it was.
        let stored = hardened_git::Filtered::Committed(&[&pathspec]);
        refuse_filtered(&filtered_files(&repo_root, &[], stored)?)?;
        refuse_removed_but_kept(&repo_root, &pathspec)?;
        let rows = get_porcelain_status(&repo_root, &pathspec)?;
        if rows.is_empty() {
            // A requested push still sends already recorded steps when nothing is new.
            let push_outcome = if push.unwrap_or(false) {
                Some(run_push(&repo_root, set_upstream))
            } else {
                None
            };
            return Ok(GitSnapshotResult {
                committed: false,
                reason: Some("no-changes".into()),
                commit_hash: None,
                subject: None,
                summary: None,
                counts: count_by_status(&[]),
                files: Vec::new(),
                staged_outside_vault: Vec::new(),
                push: push_outcome,
            });
        }

        refuse_unseen_edits(&repo_root, &pathspec)?;
        let guard = GuardedChange::uncommitted(&repo_root, &vault_dir, &pathspec)?;
        let changes = build_change_summary(&rows, &repo_root, &vault_dir, guard.withheld());
        let auto_summary = format_snapshot_summary(&changes);
        let custom = message.as_deref().map(str::trim).filter(|m| !m.is_empty());
        let subject = custom.unwrap_or(&auto_summary).to_string();
        let full_message =
            build_commit_message(&subject, &auto_summary, &changes, custom.is_some());

        let full_rows = get_full_porcelain_status(&repo_root)?;
        let staged_outside = find_staged_outside_vault(&full_rows, &pathspec);

        // Only untracked files inside the vault are added; tracked changes go through the
        // pathspec partial commit without touching the index.
        let untracked: Vec<&str> = rows
            .iter()
            .filter(|r| r.index == '?' && r.worktree == '?')
            .map(|r| r.path.as_str())
            .collect();
        if !untracked.is_empty() {
            let mut add_args: Vec<&str> = vec!["add", "--"];
            add_args.extend_from_slice(&untracked);
            let add_run = run_git_write(&repo_root, &add_args)?;
            if !add_run.success {
                let info = classify_git_error(&git_error_text(&add_run), "commit");
                return Err(classified_error_string(&info));
            }
        }

        let commit_run = run_git_with_deadline(
            &repo_root,
            &["commit", "-m", &full_message, "--", &pathspec],
            SNAPSHOT_COMMIT_DEADLINE,
        )?;
        if !commit_run.success {
            let info = classify_git_error(&git_error_text(&commit_run), "commit");
            return Err(classified_error_string(&info));
        }

        // The commit is made, so an answer that does not come hides only its name.
        let commit_hash = get_head_hash(&repo_root).ok().flatten();

        let counts = count_by_status(&changes);

        // `-u` only on the explicit send-this-branch press, never because an upstream is missing.
        let push_outcome = if push.unwrap_or(false) {
            Some(run_push(&repo_root, set_upstream))
        } else {
            None
        };

        Ok(GitSnapshotResult {
            committed: true,
            reason: None,
            commit_hash,
            subject: Some(subject),
            summary: Some(auto_summary),
            counts,
            files: changes,
            staged_outside_vault: staged_outside,
            push: push_outcome,
        })
    })
}

/// What a push after a commit is about.
struct Sender {
    upstream: Option<String>,
    detached: bool,
    has_origin: bool,
    branch: Option<String>,
    /// The named branch's own commit, not HEAD's, which a switch in between would move.
    head: Option<String>,
}

impl Sender {
    fn read(repo_root: &Path) -> Result<Self, String> {
        let detached = is_head_detached(repo_root)?;
        let branch = get_current_branch(repo_root)?.filter(|_| !detached);
        let head = match branch.as_deref() {
            Some(name) => {
                let tip = format!("refs/heads/{name}^{{commit}}");
                let out = run_git(repo_root, &["rev-parse", "--verify", "-q", &tip])?;
                out.success.then(|| out.stdout.trim().to_string())
            }
            None => None,
        };
        Ok(Self {
            upstream: get_upstream_ref(repo_root)?,
            detached,
            has_origin: get_remote_url(repo_root, "origin")?.is_some(),
            branch,
            head,
        })
    }
}

/// The commit already exists, so a push failure returns guidance, not `Err`.
/// Without `set_upstream`, `origin` or a branch, nothing is sent.
fn run_push(repo_root: &Path, set_upstream: bool) -> PushOutcome {
    let failed = |message: String, guidance: Option<String>| PushOutcome {
        pushed: false,
        remote_url: None,
        message: Some(message),
        guidance,
    };
    let Sender {
        upstream,
        detached,
        has_origin,
        branch,
        head,
    } = match Sender::read(repo_root) {
        Ok(sender) => sender,
        Err(unanswered) => return failed(unanswered, None),
    };
    let first_send = upstream.is_none();
    if detached && set_upstream && has_origin {
        // A detached HEAD has no branch name to send under.
        return failed(
            coded("push-detached-head", ""),
            Some("git switch <branch>".to_string()),
        );
    }
    let (Some(branch), Some(head)) = (branch, head) else {
        return failed(
            coded("push-no-upstream", ""),
            Some("git push -u origin <branch>".to_string()),
        );
    };
    let sent = push_destination(repo_root, &branch, upstream, set_upstream).and_then(
        |(remote, target)| {
            let out = send_commit(repo_root, &head, &remote, &target)?;
            Ok((remote, target, out))
        },
    );
    match sent {
        Ok((remote, target, out)) if out.success => {
            let tracked = !first_send || track_destination(repo_root, &branch, &remote, &target);
            PushOutcome {
                pushed: true,
                remote_url: get_remote_url(repo_root, &remote).ok().flatten(),
                message: (!tracked).then(|| coded("push-tracking-not-set", "")),
                guidance: None,
            }
        }
        Ok((_, _, out)) => {
            let info = classify_git_error(&git_error_text(&out), "push");
            failed(classified_error_string(&info), info.guidance)
        }
        Err(refusal) => {
            let guidance = (refusal.starts_with("push-no-upstream")
                || refusal.starts_with("push-other-branch"))
            .then(|| format!("git push -u origin {branch}"));
            failed(refusal, guidance)
        }
    }
}
