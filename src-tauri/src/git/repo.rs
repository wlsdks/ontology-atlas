use std::path::{Path, PathBuf};

use source_scan::{FolderPlacementError, place_folder};

use super::runner::run_git;
use crate::coded_error::coded;

#[cfg(test)]
mod tests;

/// `Ok(None)` outside a git repo.
pub(crate) fn find_repo_root(vault_dir: &Path) -> Result<Option<PathBuf>, String> {
    let out = run_git(vault_dir, &["rev-parse", "--show-toplevel"])?;
    if !out.success {
        return Ok(None);
    }
    let trimmed = out.stdout.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    Ok(trusted_root(vault_dir, PathBuf::from(trimmed)))
}

/// The top Git printed for `vault_dir`, when the app may read the repository there.
pub(crate) fn trusted_root(vault_dir: &Path, printed: PathBuf) -> Option<PathBuf> {
    // Canonicalized to match vault_dir's pathspec base (for example /var vs /private/var).
    let canonical = crate::verbatim::canonicalize(&printed).unwrap_or(printed);
    // On Windows the top is now spelled `\\?\C:\…` and `vault_dir` may be plain, as grants keep it.
    (repo_toplevel_is_trustworthy(&canonical) && confined_files::is_within(&canonical, vault_dir))
        .then_some(canonical)
}

pub(super) fn repo_toplevel_is_trustworthy(toplevel: &Path) -> bool {
    toplevel.join(".git").exists() && crate::vault_root_rejection(toplevel).is_none()
}

/// `Err` outside a repo; this never auto-inits. The `git_init` button is a separate,
/// explicit path.
pub(super) fn require_repo_root(vault_dir: &Path) -> Result<PathBuf, String> {
    match find_repo_root(vault_dir)? {
        Some(root) => Ok(root),
        None => Err(coded("git-repo-missing", "")),
    }
}

/// Where the vault lies below the repository's top, as the text a pathspec argument takes: `.`
/// when the vault is the top. A vault whose folder name is not text cannot be written in one, so
/// its lossy spelling is used, which names nothing and therefore never widens a snapshot to the
/// whole repository.
pub(super) fn vault_pathspec(repo_root: &Path, vault_dir: &Path) -> String {
    match place_folder(repo_root, vault_dir) {
        Ok(placed) => placed.path.as_str().to_string(),
        Err(FolderPlacementError::NotAskable { real }) => real
            .strip_prefix(
                confined_files::real_path(repo_root).unwrap_or_else(|_| repo_root.to_path_buf()),
            )
            .map_or_else(
                |_| ".".into(),
                |below| below.to_string_lossy().replace('\\', "/"),
            ),
        Err(FolderPlacementError::Outside { .. }) => ".".into(),
    }
}

/// The checked-out branch, `HEAD` when a commit is, or `None` before the first commit. Read from the
/// full ref: the short form of a branch that shares its name with a tag is `heads/<name>`, and no
/// branch setting is stored under that.
pub(super) fn get_current_branch(repo_root: &Path) -> Option<String> {
    let out = run_git(repo_root, &["rev-parse", "--symbolic-full-name", "HEAD"]).ok()?;
    let full = out.stdout.trim();
    let name = full.strip_prefix("refs/heads/").unwrap_or(full);
    (out.success && !name.is_empty()).then(|| name.to_string())
}

/// The branch this one follows, as `<remote>/<name>`, or a bare name for a local one. Read from the
/// full ref: a local branch named `origin/x` makes Git shorten the remote one to `remotes/origin/x`.
pub(super) fn get_upstream_ref(repo_root: &Path) -> Option<String> {
    let out = run_git(repo_root, &["rev-parse", "--symbolic-full-name", "@{u}"]).ok()?;
    let full = out.stdout.trim();
    let name = full
        .strip_prefix("refs/remotes/")
        .or_else(|| full.strip_prefix("refs/heads/"))
        .unwrap_or(full);
    (out.success && !name.is_empty()).then(|| name.to_string())
}

/// As of the last fetch, so the screen needs a separate Fetch to refresh them.
pub(super) fn divergence_counts(repo_root: &Path) -> (Option<usize>, Option<usize>) {
    let out = match run_git(
        repo_root,
        &["rev-list", "--left-right", "--count", "HEAD...@{upstream}"],
    ) {
        Ok(o) if o.success => o,
        // A vanished upstream or broken ref is unknown, not 0.
        _ => return (None, None),
    };
    let mut parts = out.stdout.split_whitespace();
    let ahead = parts.next().and_then(|v| v.parse::<usize>().ok());
    let behind = parts.next().and_then(|v| v.parse::<usize>().ok());
    (ahead, behind)
}

pub(super) fn get_head_hash(repo_root: &Path) -> Option<String> {
    let out = run_git(repo_root, &["rev-parse", "HEAD"]).ok()?;
    if !out.success {
        return None;
    }
    let trimmed = out.stdout.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

pub(super) fn get_remote_url(repo_root: &Path, remote_name: &str) -> Option<String> {
    let out = run_git(repo_root, &["remote", "get-url", remote_name]).ok()?;
    if !out.success {
        return None;
    }
    let trimmed = out.stdout.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

/// `git symbolic-ref -q HEAD` fails exactly then; if git cannot run, report not detached.
/// A merge or rebase git stopped in the middle of, read from the marker files git leaves in its
/// directory. While one stands, a commit, Pull or Push would act on a half-finished state.
pub(super) fn operation_in_progress(repo_root: &Path) -> Option<&'static str> {
    let marker = |name: &str| {
        run_git(repo_root, &["rev-parse", "--git-path", name])
            .ok()
            .filter(|out| out.success)
            .is_some_and(|out| repo_root.join(out.stdout.trim()).exists())
    };
    if marker("rebase-merge") || marker("rebase-apply") {
        Some("rebase")
    } else if marker("MERGE_HEAD") {
        Some("merge")
    } else {
        None
    }
}

pub(super) fn is_head_detached(repo_root: &Path) -> bool {
    run_git(repo_root, &["symbolic-ref", "-q", "HEAD"]).is_ok_and(|out| !out.success)
}

pub(super) fn get_head_short_hash(repo_root: &Path) -> Option<String> {
    let out = run_git(repo_root, &["rev-parse", "--short", "HEAD"]).ok()?;
    if !out.success {
        return None;
    }
    let trimmed = out.stdout.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}
