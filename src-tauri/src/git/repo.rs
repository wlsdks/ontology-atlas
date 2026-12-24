use std::path::{Path, PathBuf};

use ::project_source::source_digest;
use hardened_git::GitReadError;
use source_scan::{FolderPlacementError, place_folder};

use super::classify::first_nonempty_line;
use super::runner::{GitRun, hardened_repository, run_git};
use crate::coded_error::coded;
use crate::vault::project_binding::BoundSource;
use crate::vault::scope::validate_vault_dir;

#[cfg(test)]
mod tests;

/// The top of a repository Atlas reads, which only [`trusted_root`] makes: a folder the caller holds
/// cannot be passed in its place.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct RepositoryTop(PathBuf);

impl RepositoryTop {
    pub(crate) fn as_path(&self) -> &Path {
        &self.0
    }

    pub(crate) fn into_path(self) -> PathBuf {
        self.0
    }
}

/// `Ok(None)` outside a git repo, and also in one Git refuses: [`find_repo_root_or_refusal`] tells
/// the two apart.
pub(crate) fn find_repo_root(vault_dir: &Path) -> Result<Option<PathBuf>, String> {
    let found = printed_root(vault_dir, &ask_root(vault_dir)?);
    Ok(found.map(RepositoryTop::into_path))
}

/// The granted vault the page names, resolved, and the repository that holds it, by the rule of
/// [`find_repo_root`].
pub(crate) fn vault_and_repository(vault_path: &str) -> Result<(PathBuf, Option<PathBuf>), String> {
    let vault = validate_vault_dir(vault_path)?;
    let repository = find_repo_root(&vault)?;
    Ok((vault, repository))
}

/// The repository around the granted folder `root`, by the rule of [`require_repo_root`].
pub(super) fn repository_around(root: &Path) -> Result<RepositoryTop, String> {
    required_top(&validate_vault_dir(text_of(root)?)?)
}

pub(super) fn text_of(root: &Path) -> Result<&str, String> {
    root.to_str()
        .ok_or_else(|| coded("vault-path-unresolvable", ""))
}

/// [`find_repo_root`], where a repository Git refuses (dubious ownership, a config damaged since the last
/// read) is an error with Git's reason after the code. `Ok(None)` then says that no repository Atlas
/// reads is there, so a caller may take it as an answer. A top Atlas never reads, such as a home
/// folder kept in Git, is that too: every plain folder below it answers so.
pub(super) fn find_repo_root_or_refusal(vault_dir: &Path) -> Result<Option<PathBuf>, String> {
    Ok(top_or_refusal(vault_dir)?.map(RepositoryTop::into_path))
}

fn top_or_refusal(vault_dir: &Path) -> Result<Option<RepositoryTop>, String> {
    let out = ask_root(vault_dir)?;
    if !out.success && !has_no_git_entry(vault_dir) {
        let reason = first_nonempty_line(&out.stderr);
        return Err(coded("git-repo-missing", reason.unwrap_or_default()));
    }
    Ok(printed_root(vault_dir, &out))
}

fn ask_root(vault_dir: &Path) -> Result<GitRun, String> {
    run_git(vault_dir, &["rev-parse", "--show-toplevel"])
}

fn printed_root(vault_dir: &Path, out: &GitRun) -> Option<RepositoryTop> {
    let printed = out.stdout.trim();
    (out.success && !printed.is_empty())
        .then(|| trusted_root(vault_dir, PathBuf::from(printed)))
        .flatten()
}

/// No `.git` in `folder` or in any folder above it. One that cannot be looked for counts as there.
pub(super) fn has_no_git_entry(folder: &Path) -> bool {
    folder.ancestors().all(|folder| {
        matches!(
            std::fs::symlink_metadata(folder.join(".git")),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound
        )
    })
}

/// What stands around a folder, for a caller that stops the search and reads why it failed.
pub(crate) enum RepositoryAround {
    At(RepositoryTop),
    /// One whose top Atlas never reads, such as a home folder kept in Git.
    NotRead,
    /// No `.git` lies at the folder or above it.
    NoRepository,
}

/// The repository `folder` is in, looked for until `ended`. Git also answers with a refusal for a
/// repository it does not trust, as on a drive another account wrote, so none is said only where no
/// `.git` lies at the folder or above it.
pub(crate) fn locate_repository(
    folder: &Path,
    ended: impl Fn() -> bool + Send + Sync + 'static,
) -> Result<RepositoryAround, GitReadError> {
    let located = hardened_repository(folder)
        .stopping_when(ended)
        .located_top_level();
    match located {
        Ok(top) => Ok(match trusted_root(folder, top) {
            Some(root) => RepositoryAround::At(root),
            None if has_no_git_entry(folder) => RepositoryAround::NoRepository,
            None => RepositoryAround::NotRead,
        }),
        Err(GitReadError::Failed { .. }) if has_no_git_entry(folder) => {
            Ok(RepositoryAround::NoRepository)
        }
        Err(error) => Err(error),
    }
}

/// The top Git printed for `vault_dir`, when the app may read the repository there.
fn trusted_root(vault_dir: &Path, printed: PathBuf) -> Option<RepositoryTop> {
    // Canonicalized to match vault_dir's pathspec base (for example /var vs /private/var).
    let canonical = crate::verbatim::canonicalize(&printed).unwrap_or(printed);
    // On Windows the top is now spelled `\\?\C:\…` and `vault_dir` may be plain, as grants keep it.
    (repo_toplevel_is_trustworthy(&canonical) && confined_files::is_within(&canonical, vault_dir))
        .then_some(RepositoryTop(canonical))
}

/// Whether the bound folder is still what it was connected as: the top of its own repository, or a
/// folder in none.
pub(crate) fn verify_identity(binding: &BoundSource) -> Result<(), String> {
    let git_root = find_repo_root(&binding.root)?;
    let kind = if git_root.is_some() { "git" } else { "folder" };
    if git_root.as_ref().is_some_and(|p| p != &binding.root) || kind != binding.kind {
        return Err("binding_identity_changed".into());
    }
    let root = binding.root.to_string_lossy();
    let expected = source_digest(&[kind.as_bytes(), root.as_bytes()]);
    if expected != binding.source_id {
        return Err("binding_identity_changed".into());
    }
    Ok(())
}

pub(super) fn repo_toplevel_is_trustworthy(toplevel: &Path) -> bool {
    toplevel.join(".git").exists() && crate::vault_root_rejection(toplevel).is_none()
}

/// `Err` outside a repo; this never auto-inits. The `git_init` button is a separate,
/// explicit path. The bare code means that there is no repository; one Git refuses has its reason
/// after it, which no reader takes as "none".
pub(super) fn require_repo_root(vault_dir: &Path) -> Result<PathBuf, String> {
    required_top(vault_dir).map(RepositoryTop::into_path)
}

pub(super) fn required_top(vault_dir: &Path) -> Result<RepositoryTop, String> {
    top_or_refusal(vault_dir)?.ok_or_else(|| coded("git-repo-missing", ""))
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

pub(super) fn get_head_hash(repo_root: &Path) -> Result<Option<String>, String> {
    answer(repo_root, &["rev-parse", "HEAD"])
}

pub(super) fn get_remote_url(
    repo_root: &Path,
    remote_name: &str,
) -> Result<Option<String>, String> {
    answer(repo_root, &["remote", "get-url", remote_name])
}

/// A merge or rebase git stopped in the middle of, read from the marker files git leaves in its
/// directory. While one stands, a commit, Pull or Push would act on a half-finished state.
pub(super) fn operation_in_progress(repo_root: &Path) -> Result<Option<&'static str>, String> {
    let marker = |name: &str| -> Result<bool, String> {
        let place = answer(repo_root, &["rev-parse", "--git-path", name])?;
        Ok(place.is_some_and(|place| repo_root.join(place).exists()))
    };
    Ok(if marker("rebase-merge")? || marker("rebase-apply")? {
        Some("rebase")
    } else if marker("MERGE_HEAD")? {
        Some("merge")
    } else {
        None
    })
}

/// `git symbolic-ref -q HEAD` fails exactly then.
pub(super) fn is_head_detached(repo_root: &Path) -> Result<bool, String> {
    Ok(!run_git(repo_root, &["symbolic-ref", "-q", "HEAD"])?.success)
}

pub(super) fn get_head_short_hash(repo_root: &Path) -> Result<Option<String>, String> {
    answer(repo_root, &["rev-parse", "--short", "HEAD"])
}
