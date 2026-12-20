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

/// A file larger than this is not committed, nor a change larger than `LARGEST_CHANGE` in all.
const LARGEST_FILE: u64 = 10 * 1024 * 1024;
const LARGEST_CHANGE: u64 = 50 * 1024 * 1024;

/// Why Atlas did not commit a fix, in the code the page reads (`fix-not-committed`).
fn not_committed(why: &str, path: &str) -> String {
    format!("fix-not-committed:{why}:{path}")
}

/// Commits everything the fix worktree holds on the fix branch, when anything changed, and answers
/// the branch's commit: the agent's own sandbox keeps Git's folders closed to it, so its changes
/// are uncommitted. Every conversation of the fix has ended first, so nothing changes the files
/// while this runs. Only ordinary files and links are committed, each within `LARGEST_FILE` and
/// all within `LARGEST_CHANGE`; anything else refuses the commit. The app's hardened Git runs no
/// hook or monitor the worktree could name, and stores a link as a link, never reading through it.
pub(super) fn commit(fix: &FixGround) -> Result<String, String> {
    let status = git(
        &fix.worktree,
        &[
            "status",
            "--porcelain=v1",
            "-z",
            "--untracked-files=all",
            "--no-renames",
        ],
    )?;
    let mut total = 0;
    // Each entry is two status letters, a space, then the path.
    for path in status
        .split(|byte| *byte == 0)
        .filter_map(|entry| entry.get(3..))
    {
        if path.is_empty() {
            continue;
        }
        let path = String::from_utf8_lossy(path).into_owned();
        let Ok(meta) = std::fs::symlink_metadata(fix.worktree.join(&path)) else {
            continue;
        };
        // A link is stored as its target's name; a folder that replaced a file has its files
        // listed one by one.
        if meta.is_symlink() || meta.is_dir() {
            continue;
        }
        if !meta.is_file() {
            return Err(not_committed("not-a-file", &path));
        }
        if meta.len() > LARGEST_FILE {
            return Err(not_committed("too-large", &path));
        }
        total += meta.len();
        if total > LARGEST_CHANGE {
            return Err(not_committed("too-large", &path));
        }
    }
    git(&fix.worktree, &["add", "--all"])?;
    if !run(&fix.worktree, &["diff", "--cached", "--quiet"])?
        .status
        .success()
    {
        let message = format!("fix: {} (an Atlas fix conversation)", fix.branch);
        git(
            &fix.worktree,
            &["commit", "--quiet", "--no-verify", "--message", &message],
        )?;
    }
    tip(fix)
}

/// The fix branch's commit, read in the checked-out folder.
pub(super) fn tip(fix: &FixGround) -> Result<String, String> {
    let reference = format!("refs/heads/{}^{{commit}}", fix.branch);
    let out = git(
        &fix.repo_root,
        &["rev-parse", "--verify", "--quiet", &reference],
    )?;
    Ok(String::from_utf8_lossy(&out).trim().to_string())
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
