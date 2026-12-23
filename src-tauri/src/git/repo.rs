use std::path::{Path, PathBuf};

use hardened_git::OperationInProgress;
use source_scan::{FolderPlacementError, place_folder};

use super::briefing::valid_hash;
use super::classify::first_nonempty_line;
use super::runner::run_git;
use crate::coded_error::coded;

#[cfg(test)]
mod tests;

/// What a file inside `.git` holds. Anything else under its name is an error: a pipe there would hold
/// the read for ever.
pub(super) fn read_plain_file(file: &Path) -> std::io::Result<Vec<u8>> {
    if !std::fs::symlink_metadata(file)?.is_file() {
        return Err(std::io::Error::other("not a plain file"));
    }
    std::fs::read(file)
}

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

/// Whether `folder` holds what Git keeps, not files a person works on: a bare repository, a `.git`
/// folder, any folder inside either, or a folder whose `.git` names a bare repository. None has a
/// work tree, so [`find_repo_root`] answers as it does outside a repository. A `git init` there would
/// put a second, empty repository where everybody who has the folder as a remote then arrives.
///
/// Every run here refuses to find a bare repository by itself (`hardened_git`), which would read as
/// "no" to this question. It is allowed for this one alone: `rev-parse` starts no program.
pub(super) fn holds_git_data(folder: &Path) -> Result<bool, String> {
    let asked = [
        "-c",
        "safe.bareRepository=all",
        "rev-parse",
        "--is-inside-git-dir",
        "--is-bare-repository",
    ];
    let out = run_git(folder, &asked)?;
    Ok(out.success && out.stdout.lines().any(|answer| answer == "true"))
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

/// What Git printed to a question about the repository. `Ok(None)` when it answered that there is no
/// such thing; a Git that did not answer is an error, never "there is none".
fn answer(repo_root: &Path, args: &[&str]) -> Result<Option<String>, String> {
    let out = run_git(repo_root, args)?;
    let said = out.stdout.trim();
    Ok((out.success && !said.is_empty()).then(|| said.to_string()))
}

/// The checked-out branch, `HEAD` when a commit is, or `None` before the first commit. Read from the
/// full ref: the short form of a branch that shares its name with a tag is `heads/<name>`, and no
/// branch setting is stored under that.
pub(super) fn get_current_branch(repo_root: &Path) -> Result<Option<String>, String> {
    let full = answer(repo_root, &["rev-parse", "--symbolic-full-name", "HEAD"])?;
    Ok(full.map(|full| {
        full.strip_prefix("refs/heads/")
            .unwrap_or(&full)
            .to_string()
    }))
}

/// The branch this one follows, as `<remote>/<name>`, or a bare name for a local one. Read from the
/// full ref: a local branch named `origin/x` makes Git shorten the remote one to `remotes/origin/x`.
pub(super) fn get_upstream_ref(repo_root: &Path) -> Result<Option<String>, String> {
    let full = answer(repo_root, &["rev-parse", "--symbolic-full-name", "@{u}"])?;
    Ok(full.map(|full| {
        full.strip_prefix("refs/remotes/")
            .or_else(|| full.strip_prefix("refs/heads/"))
            .unwrap_or(&full)
            .to_string()
    }))
}

/// As of the last fetch, so the screen needs a separate Fetch to refresh them. A vanished upstream
/// or broken ref is unknown, not 0.
pub(super) fn divergence_counts(
    repo_root: &Path,
) -> Result<(Option<usize>, Option<usize>), String> {
    let counts = ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"];
    let said = answer(repo_root, &counts)?.unwrap_or_default();
    let mut parts = said.split_whitespace();
    let ahead = parts.next().and_then(|v| v.parse::<usize>().ok());
    let behind = parts.next().and_then(|v| v.parse::<usize>().ok());
    Ok((ahead, behind))
}

/// The commit `HEAD` names, `None` before the first one. Git ends alike when it only failed, and what
/// no commit holds is read with other rules, so that is an error here.
pub(super) fn read_head(repo_root: &Path) -> Result<Option<String>, String> {
    let named = run_git(repo_root, &["rev-parse", "HEAD"])?;
    let hash = named.stdout.trim();
    if named.success && valid_hash(hash) {
        return Ok(Some(hash.to_string()));
    }
    // Before its first commit a branch is checked out that no list of branches holds.
    if let Some(branch) = answer(repo_root, &["symbolic-ref", "-q", "HEAD"])? {
        let same = ["for-each-ref", "--format=%(refname)", &branch];
        let same = run_git(repo_root, &same)?;
        if same.success && !same.stdout.lines().any(|name| name == branch) {
            return Ok(None);
        }
    }
    let said = first_nonempty_line(&named.stderr);
    Err(coded(
        "git-command-failed",
        said.unwrap_or_else(|| "HEAD".into()),
    ))
}

pub(super) fn get_remote_url(
    repo_root: &Path,
    remote_name: &str,
) -> Result<Option<String>, String> {
    answer(repo_root, &["remote", "get-url", remote_name])
}

/// What Git was stopped in the middle of. One that did not answer is an error, never "nothing".
pub(super) fn unfinished(repo_root: &Path) -> Result<Option<OperationInProgress>, String> {
    let place = run_git(repo_root, &["rev-parse", "--absolute-git-dir"])?;
    if !place.success {
        let said = first_nonempty_line(&place.stderr);
        return Err(coded("git-command-failed", said.unwrap_or_default()));
    }
    let git_dir = place.stdout.trim_end_matches(['\r', '\n']);
    Ok(OperationInProgress::in_git_dir(Path::new(git_dir)))
}

/// `git symbolic-ref -q HEAD` fails exactly then.
pub(super) fn is_head_detached(repo_root: &Path) -> Result<bool, String> {
    Ok(!run_git(repo_root, &["symbolic-ref", "-q", "HEAD"])?.success)
}

pub(super) fn get_head_short_hash(repo_root: &Path) -> Result<Option<String>, String> {
    answer(repo_root, &["rev-parse", "--short", "HEAD"])
}
