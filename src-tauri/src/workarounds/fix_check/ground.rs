//! Where a fix stands on disk, read through the fix list's own lookup: its worktree, branch and
//! base commit, and the detached worktree of that base the check runs in.

use std::path::{Path, PathBuf};
use std::process::{Output, Stdio};

use super::super::fix_worktree::{FixStarts, located};

/// A fix found on disk.
pub(super) struct FixGround {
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

fn git_text(cwd: &Path, args: &[&str]) -> Result<String, String> {
    git(cwd, args).map(|out| String::from_utf8_lossy(&out).trim().to_string())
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
        worktree: fix.worktree,
        branch: fix.branch,
        base_commit: fix.base_commit,
    })
}

/// Whether `folder` is the top of a worktree of the same repository as `worktree`.
fn is_worktree_of(folder: &Path, worktree: &Path) -> bool {
    let top = git_text(folder, &["rev-parse", "--show-toplevel"]);
    let common = git_text(
        folder,
        &["rev-parse", "--path-format=absolute", "--git-common-dir"],
    );
    let fix_common = git_text(
        worktree,
        &["rev-parse", "--path-format=absolute", "--git-common-dir"],
    );
    let same = |a: &str, b: &Path| std::fs::canonicalize(a).ok() == std::fs::canonicalize(b).ok();
    matches!((top, common, fix_common), (Ok(top), Ok(common), Ok(fix_common))
        if same(&top, folder) && common == fix_common)
}

/// A detached worktree of `base_commit` at `base`, clean: made when missing, reset when it is
/// already one of this repository's.
pub(super) fn ready_base(worktree: &Path, base: &Path, base_commit: &str) -> Result<(), String> {
    if !base.exists() {
        let path = base.to_string_lossy();
        git(
            worktree,
            &["worktree", "add", "--detach", "--quiet", &path, base_commit],
        )?;
        return Ok(());
    }
    if !is_worktree_of(base, worktree) {
        return Err("worktree-failed:base-occupied".to_string());
    }
    git(
        base,
        &["checkout", "--force", "--detach", "--quiet", base_commit],
    )?;
    git(base, &["clean", "-fdq"])?;
    Ok(())
}

/// Removes the base worktree when it is one of this repository's; anything else stays.
pub(super) fn drop_base(worktree: &Path, base: &Path) {
    if base.exists() && is_worktree_of(base, worktree) {
        let path = base.to_string_lossy();
        // A base left behind is made clean again by the next check.
        let _ = git(worktree, &["worktree", "remove", "--force", &path]);
    }
}
