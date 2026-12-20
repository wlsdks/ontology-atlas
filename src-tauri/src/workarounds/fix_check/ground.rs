//! Where a fix stands on disk, read through the fix list's own lookup: its worktree, branch and
//! base commit, and the detached worktree of that base the check runs in. The check conversation
//! writes in that worktree, so the app never asks Git inside it which repository it is: it makes
//! it from the checked-out folder, and deletes it, record and all, before making it again.

use std::path::{Path, PathBuf};
use std::process::{Output, Stdio};

use super::super::fix_worktree::{FixStarts, located, remove_check_worktree};

/// A fix found on disk.
pub(super) struct FixGround {
    /// The checked-out folder the fix was made from: every `git` that makes or removes the check
    /// worktree runs here.
    pub(super) repo_root: PathBuf,
    pub(super) worktree: PathBuf,
    pub(super) branch: String,
    /// The commit the branch was made from.
    pub(super) base_commit: String,
}

fn run(cwd: &Path, args: &[&str]) -> Result<Output, String> {
    crate::git::git_command(cwd, args)
        .map_err(|reason| format!("worktree-failed:{reason}"))?
        .env("LC_ALL", "C")
        .stdin(Stdio::null())
        .output()
        .map_err(|error| format!("worktree-failed:{error}"))
}

/// `git` in `cwd`, its output on success.
pub(super) fn git(cwd: &Path, args: &[&str]) -> Result<Vec<u8>, String> {
    let output = run(cwd, args)?;
    if output.status.success() {
        Ok(output.stdout)
    } else {
        let said = String::from_utf8_lossy(&output.stderr);
        Err(format!(
            "worktree-failed:{}",
            said.lines().next().unwrap_or("git").trim()
        ))
    }
}

/// The fix `fix_id` names, as the fix list reads it from Git, with the commit it was made from.
pub(super) fn locate(
    starts: &FixStarts,
    fixes_root: &Path,
    fix_id: &str,
) -> Result<FixGround, String> {
    let fix = located(starts, fixes_root, fix_id)?;
    if fix.base_commit.is_empty() {
        return Err("worktree-failed:no-base".to_string());
    }
    Ok(FixGround {
        repo_root: fix.repo_root,
        worktree: fix.worktree,
        branch: fix.branch,
        base_commit: fix.base_commit,
    })
}

/// Commits everything the fix worktree holds on the fix branch, when anything changed: the agent's
/// own sandbox keeps Git's folders closed to it, so its turn ends with the changes uncommitted.
/// The app's hardened Git runs no hook or monitor the worktree could name, and stores a link as a
/// link.
pub(super) fn commit(fix: &FixGround) -> Result<(), String> {
    git(&fix.worktree, &["add", "--all"])?;
    if run(&fix.worktree, &["diff", "--cached", "--quiet"])?.status.success() {
        return Ok(());
    }
    let message = format!("fix: {} (an Atlas fix conversation)", fix.branch);
    git(
        &fix.worktree,
        &["commit", "--quiet", "--no-verify", "--message", &message],
    )?;
    Ok(())
}

/// A fresh detached worktree of the fix's base commit at `base`, made from the checked-out folder.
/// The last check's worktree goes first: one a check wrote in is never used again. A path there
/// Atlas did not make is left alone and refuses the check.
pub(super) fn ready_base(fix: &FixGround, base: &Path) -> Result<(), String> {
    if !remove_check_worktree(&fix.repo_root, &fix.worktree)? {
        return Err("worktree-failed:base-occupied".to_string());
    }
    let path = base.to_string_lossy();
    git(
        &fix.repo_root,
        &[
            "worktree",
            "add",
            "--detach",
            "--quiet",
            &path,
            &fix.base_commit,
        ],
    )?;
    Ok(())
}

/// Removes the check worktree once judged; a new check makes it again.
pub(super) fn drop_base(fix: &FixGround) {
    let _ = remove_check_worktree(&fix.repo_root, &fix.worktree);
}
