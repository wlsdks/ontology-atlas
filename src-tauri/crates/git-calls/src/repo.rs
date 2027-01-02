use std::path::{Path, PathBuf};

use ::project_source::source_digest;
use confined_files::has_no_git_entry;
use hardened_git::{GitReadError, OperationInProgress};
use source_scan::{FolderPlacementError, place_folder};

use super::classify::first_nonempty_line;
use super::index_lock::end_left;
use super::runner::{GitRun, hardened_repository, run_git};
use super::worktree_places::{common_dir, main_folder};
use atlas_contract::coded_error::coded;
use granted_vault::{BoundSource, GrantedSource, GrantedVault};

#[cfg(test)]
mod tests;

/// The top of a repository Atlas reads, which only [`trusted_root`] makes: a folder the caller holds
/// cannot be passed in its place.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RepositoryTop(PathBuf);

impl RepositoryTop {
    pub fn as_path(&self) -> &Path {
        &self.0
    }

    pub fn into_path(self) -> PathBuf {
        self.0
    }
}

pub fn valid_hash(value: &str) -> bool {
    matches!(value.len(), 40 | 64) && value.bytes().all(|b| b.is_ascii_hexdigit())
}

/// What a file inside `.git` holds. Anything else under its name is an error: a pipe there would hold
/// the read for ever.
pub fn read_plain_file(file: &Path) -> std::io::Result<Vec<u8>> {
    if !std::fs::symlink_metadata(file)?.is_file() {
        return Err(std::io::Error::other("not a plain file"));
    }
    std::fs::read(file)
}

/// `Ok(None)` outside a git repo, and also in one Git refuses: [`find_repo_root_or_refusal`] tells
/// the two apart.
pub fn find_repo_root(vault_dir: &Path) -> Result<Option<PathBuf>, String> {
    let found = printed_root(vault_dir, &ask_root(vault_dir)?);
    Ok(found.map(RepositoryTop::into_path))
}

/// The granted vault the page names, resolved, and the repository that holds it, by the rule of
/// [`find_repo_root`].
pub fn vault_and_repository(vault_path: &str) -> Result<(GrantedVault, Option<PathBuf>), String> {
    let vault = GrantedVault::named_or_code(vault_path)?;
    let repository = find_repo_root(&vault)?;
    Ok((vault, repository))
}

/// The repository around the granted folder `root`, by the rule of [`require_repo_root`].
pub fn repository_around(root: &Path) -> Result<RepositoryTop, String> {
    required_top(&GrantedVault::named_or_code(text_of(root)?)?)
}

pub fn text_of(root: &Path) -> Result<&str, String> {
    root.to_str()
        .ok_or_else(|| coded("vault-path-unresolvable", ""))
}

/// [`find_repo_root`], where a repository Git refuses (dubious ownership, a config damaged since the last
/// read) is an error with Git's reason after the code. `Ok(None)` then says that no repository Atlas
/// reads is there, so a caller may take it as an answer. A top Atlas never reads, such as a home
/// folder kept in Git, is that too: every plain folder below it answers so.
pub fn find_repo_root_or_refusal(vault_dir: &Path) -> Result<Option<PathBuf>, String> {
    Ok(top_or_refusal(vault_dir)?.map(RepositoryTop::into_path))
}

/// The folder that stands for the project `folder` is of: the main checkout of its repository, as a worktree is
/// work of that project, and `folder` itself where there is none. An error is no answer to that.
pub fn project_around(folder: &Path) -> Result<PathBuf, String> {
    if has_no_git_entry(folder) {
        return Ok(folder.to_path_buf());
    }
    let top = find_repo_root_or_refusal(folder)?.unwrap_or_else(|| folder.to_path_buf());
    let main = common_dir(&top).and_then(|common| main_folder(&common));
    Ok(main.unwrap_or(top))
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

/// The top of the repository of a code folder the person connected, where they granted that top itself
/// and the repository knows it. What a `.git` there may name besides is nothing they connected.
pub fn repository_of_code(folder: &GrantedSource) -> Result<Option<PathBuf>, String> {
    let Some(top) = find_repo_root(folder)? else {
        return Ok(None);
    };
    let one_line = |asked: &[&str]| -> Result<Option<String>, String> {
        let out = run_git(&top, asked)?;
        Ok(out.success.then(|| out.stdout.trim().to_string()))
    };
    let absolute = |what| one_line(&["rev-parse", "--path-format=absolute", what]);
    let (Some(own), Some(shared)) = (absolute("--git-dir")?, absolute("--git-common-dir")?) else {
        return Ok(None);
    };
    let named = one_line(&["config", "--get", "core.worktree"])?;
    let is_its_own = granted_vault::is_source_granted(&top)
        && confined_files::is_checkout_of(&top, own.as_ref(), shared.as_ref(), named.as_deref());
    Ok(is_its_own.then_some(top))
}

/// What stands around a folder, for a caller that stops the search and reads why it failed.
pub enum RepositoryAround {
    At(RepositoryTop),
    /// One whose top Atlas never reads, such as a home folder kept in Git.
    NotRead,
    /// No `.git` lies at the folder or above it.
    NoRepository,
}

/// The repository `folder` is in, looked for until `ended`. Git also answers with a refusal for a
/// repository it does not trust, as on a drive another account wrote, so none is said only where no
/// `.git` lies at the folder or above it.
pub fn locate_repository(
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
    let canonical = confined_files::verbatim::canonicalize(&printed).unwrap_or(printed);
    (confined_files::is_repository_top_of(&canonical, vault_dir)
        && granted_vault::vault_root_rejection(&canonical).is_none())
    .then_some(RepositoryTop(canonical))
}

/// The top of the worktree around `vault_dir`, by the rule of [`find_repo_root`] but without starting
/// Git: `.git` is looked for on the way up.
pub fn top_without_git(vault_dir: &Path) -> Option<PathBuf> {
    let top = vault_dir
        .ancestors()
        .find(|folder| folder.join(".git").exists())?;
    trusted_root(vault_dir, top.to_path_buf()).map(RepositoryTop::into_path)
}

/// Whether the bound folder is still what it was connected as: the top of its own repository, or a
/// folder in none.
pub fn verify_identity(binding: &BoundSource) -> Result<(), String> {
    let folder = binding.granted()?.into_path();
    let git_root = find_repo_root(&folder)?;
    let kind = if git_root.is_some() { "git" } else { "folder" };
    if git_root.as_ref().is_some_and(|p| p != &folder) || kind != binding.kind {
        return Err("binding_identity_changed".into());
    }
    let root = confined_files::verbatim::as_recorded(&folder).to_string_lossy();
    let expected = source_digest(&[kind.as_bytes(), root.as_bytes()]);
    if expected != binding.source_id {
        return Err("binding_identity_changed".into());
    }
    Ok(())
}

/// Whether `folder` holds what Git keeps, not files a person works on: a bare repository, a `.git`
/// folder, any folder inside either, or a folder whose `.git` names a bare repository. None has a
/// work tree, so [`find_repo_root`] answers as it does outside a repository. A `git init` there would
/// put a second, empty repository where everybody who has the folder as a remote then arrives.
///
/// Every run here refuses to find a bare repository by itself (`hardened_git`), which would read as
/// "no" to this question. It is allowed for this one alone: `rev-parse` starts no program.
pub fn holds_git_data(folder: &Path) -> Result<bool, String> {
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
/// explicit path. The bare code means that there is no repository; one Git refuses has its reason
/// after it, which no reader takes as "none".
pub fn require_repo_root(vault_dir: &Path) -> Result<PathBuf, String> {
    required_top(vault_dir).map(RepositoryTop::into_path)
}

pub fn required_top(vault_dir: &Path) -> Result<RepositoryTop, String> {
    top_or_refusal(vault_dir)?.ok_or_else(|| coded("git-repo-missing", ""))
}

/// Where the vault lies below the repository's top, as the text a pathspec argument takes: `.`
/// when the vault is the top. A vault whose folder name is not text cannot be written in one, so
/// its lossy spelling is used, which names nothing and therefore never widens a snapshot to the
/// whole repository.
pub fn vault_pathspec(repo_root: &Path, vault_dir: &Path) -> String {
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
pub fn get_current_branch(repo_root: &Path) -> Result<Option<String>, String> {
    let full = answer(repo_root, &["rev-parse", "--symbolic-full-name", "HEAD"])?;
    Ok(full.map(|full| {
        full.strip_prefix("refs/heads/")
            .unwrap_or(&full)
            .to_string()
    }))
}

/// The branch this one follows, as `<remote>/<name>`, or a bare name for a local one. Read from the
/// full ref: a local branch named `origin/x` makes Git shorten the remote one to `remotes/origin/x`.
pub fn get_upstream_ref(repo_root: &Path) -> Result<Option<String>, String> {
    let full = answer(repo_root, &["rev-parse", "--symbolic-full-name", "@{u}"])?;
    Ok(full.as_deref().map(short_upstream))
}

/// The commit the upstream stood on at the last fetch.
pub fn get_upstream_hash(repo_root: &Path) -> Result<Option<String>, String> {
    answer(repo_root, &["rev-parse", "@{u}"])
}

fn short_upstream(full: &str) -> String {
    full.strip_prefix("refs/remotes/")
        .or_else(|| full.strip_prefix("refs/heads/"))
        .unwrap_or(full)
        .to_string()
}

/// Where a branch stands, all from one run of Git.
#[derive(Debug, PartialEq, Eq)]
pub struct CheckedOutBranch {
    pub head: String,
    pub short_head: String,
    /// As [`get_upstream_ref`] names it.
    pub upstream: Option<String>,
    /// As of the last fetch. `None` without an upstream.
    pub ahead: Option<usize>,
    pub behind: Option<usize>,
}

impl CheckedOutBranch {
    /// `None` when Git lists no branch spelled as `branch`, a full ref: it has no commit, or a disk
    /// that ignores case checked it out by another spelling. Git also lists `feat/x` for `feat`.
    pub fn read(repo_root: &Path, branch: &str) -> Result<Option<Self>, String> {
        let row = "--format=%(refname)%00%(objectname)%00%(objectname:short)%00%(upstream)%00%(upstream:track,nobracket)";
        let listed = run_git(repo_root, &["for-each-ref", row, branch])?;
        if !listed.success {
            let said = first_nonempty_line(&listed.stderr);
            return Err(coded("git-command-failed", said.unwrap_or_default()));
        }
        Ok(listed
            .stdout
            .lines()
            .filter_map(|row| row.split_once('\0'))
            .find(|(listed_ref, _)| *listed_ref == branch)
            .and_then(|(_, facts)| Self::of_facts(facts)))
    }

    fn of_facts(facts: &str) -> Option<Self> {
        let [head, short_head, upstream, track] = facts.split('\0').collect::<Vec<_>>()[..] else {
            return None;
        };
        let follows = !upstream.is_empty() && track != "gone";
        let count = |word: &str| {
            let told = track.split(", ").find_map(|part| part.strip_prefix(word));
            told.map_or(Some(0), |count| count.trim().parse().ok())
        };
        Some(Self {
            head: head.to_string(),
            short_head: short_head.to_string(),
            upstream: follows.then(|| short_upstream(upstream)),
            ahead: follows.then(|| count("ahead")).flatten(),
            behind: follows.then(|| count("behind")).flatten(),
        })
    }
}

/// As of the last fetch, so the screen needs a separate Fetch to refresh them. A vanished upstream
/// or broken ref is unknown, not 0.
pub fn divergence_counts(repo_root: &Path) -> Result<(Option<usize>, Option<usize>), String> {
    let counts = ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"];
    let said = answer(repo_root, &counts)?.unwrap_or_default();
    let mut parts = said.split_whitespace();
    let ahead = parts.next().and_then(|v| v.parse::<usize>().ok());
    let behind = parts.next().and_then(|v| v.parse::<usize>().ok());
    Ok((ahead, behind))
}

/// The commit `HEAD` names, `None` before the first one. Git ends alike when it only failed, and what
/// no commit holds is read with other rules, so that is an error here.
pub fn read_head(repo_root: &Path) -> Result<Option<String>, String> {
    let named = run_git(repo_root, &["rev-parse", "HEAD"])?;
    let hash = named.stdout.trim();
    if named.success && valid_hash(hash) {
        return Ok(Some(hash.to_string()));
    }
    // Before its first commit a branch is checked out that no list of branches holds.
    if let Some(branch) = checked_out_ref(repo_root)? {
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

pub fn get_remote_url(repo_root: &Path, remote_name: &str) -> Result<Option<String>, String> {
    answer(repo_root, &["remote", "get-url", remote_name])
}

/// What Git was stopped in the middle of. One that did not answer is an error, never "nothing". A step of
/// Atlas's own that was cut off is ended first.
pub fn unfinished(repo_root: &Path) -> Result<Option<OperationInProgress>, String> {
    let place = run_git(repo_root, &["rev-parse", "--absolute-git-dir"])?;
    if !place.success {
        let said = first_nonempty_line(&place.stderr);
        return Err(coded("git-command-failed", said.unwrap_or_default()));
    }
    let git_dir = Path::new(place.stdout.trim_end_matches(['\r', '\n']));
    end_left(repo_root, &git_dir.join("index"));
    Ok(OperationInProgress::in_git_dir(git_dir))
}

/// The full ref of the branch `HEAD` is on, with or without a commit; `None` on a detached head.
pub fn checked_out_ref(repo_root: &Path) -> Result<Option<String>, String> {
    answer(repo_root, &["symbolic-ref", "-q", "HEAD"])
}

pub fn is_head_detached(repo_root: &Path) -> Result<bool, String> {
    Ok(checked_out_ref(repo_root)?.is_none())
}

pub fn get_head_short_hash(repo_root: &Path) -> Result<Option<String>, String> {
    answer(repo_root, &["rev-parse", "--short", "HEAD"])
}
