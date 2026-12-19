//! Where a fix stands on disk, read from Git: its worktree, branch and base commit, and the
//! detached worktree of that base the check runs in.

use std::path::{Path, PathBuf};
use std::process::{Output, Stdio};

/// The code a fix fails with when no worktree under the fixes folder is on its branch.
pub(super) const WORKTREE_GONE: &str = "worktree-gone";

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

/// The worktree under `fixes_root` (`<repo>-<hash>/<branch-leaf>`) whose branch is `fix_id`, and
/// the commit its branch was made from.
pub(super) fn locate(fixes_root: &Path, fix_id: &str) -> Result<FixGround, String> {
    if !fix_id.starts_with("atlas/fix-") {
        return Err(WORKTREE_GONE.to_string());
    }
    let worktree = candidates(fixes_root)
        .into_iter()
        .find(|folder| {
            git_text(folder, &["symbolic-ref", "-q", "--short", "HEAD"])
                .is_ok_and(|branch| branch == fix_id)
        })
        .ok_or_else(|| WORKTREE_GONE.to_string())?;
    let reference = format!("refs/heads/{fix_id}");
    // The reflog's oldest entry is where the branch was made; later ones are the agent's commits.
    let reflog = git_text(
        &worktree,
        &["reflog", "show", "--format=%H", &reference, "--"],
    )?;
    let base_commit = reflog
        .lines()
        .last()
        .filter(|commit| !commit.is_empty())
        .map(str::to_string)
        .ok_or_else(|| "worktree-failed:no-base".to_string())?;
    Ok(FixGround {
        worktree,
        branch: fix_id.to_string(),
        base_commit,
    })
}

/// The folders two levels below `fixes_root` that are not a base's.
fn candidates(fixes_root: &Path) -> Vec<PathBuf> {
    let folders = |folder: &Path| -> Vec<PathBuf> {
        std::fs::read_dir(folder)
            .into_iter()
            .flatten()
            .flatten()
            .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
            .map(|entry| entry.path())
            .collect()
    };
    let mut found: Vec<PathBuf> = folders(fixes_root)
        .iter()
        .flat_map(|repository| folders(repository))
        .filter(|folder| {
            !folder
                .file_name()
                .is_some_and(|name| name.to_string_lossy().ends_with("-base"))
        })
        .collect();
    found.sort();
    found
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
