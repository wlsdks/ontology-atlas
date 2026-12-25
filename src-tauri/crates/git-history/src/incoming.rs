//! What Pull would bring, as of the last fetch: this read never reaches the remote.

#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::collections::{BTreeSet, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, UNIX_EPOCH};

use serde::Serialize;

use super::commits::{GitCommitInfo, read_history};
use super::repo::{get_remote_url, get_upstream_ref, require_repo_root, vault_pathspec};
use super::runner::run_git;
use granted_vault::GrantedVault;
use shown_changes::changes::get_porcelain_status;

#[cfg(test)]
mod tests;

/// Incoming commits sent; `in_folder` counts them all.
const MAX_INCOMING: u32 = 200;

/// A document both sides changed since they parted.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedDocument {
    path: String,
    /// In a commit only this branch has.
    committed_here: bool,
    uncommitted_here: bool,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitIncoming {
    /// `None` when this branch follows no remote branch: nothing below is then known.
    upstream: Option<String>,
    /// When a fetch from any worktree last named the followed branch, in milliseconds; `None` when
    /// no record says it was ever checked.
    last_check: Option<f64>,
    /// Incoming commits in the whole repository, as `git_status` counts `behind`; `None` when the
    /// two could not be compared, as before the first commit.
    total: Option<usize>,
    /// Of those, the ones that touch the folder.
    in_folder: Option<usize>,
    /// The ones that touch the folder, newest first, at most [`MAX_INCOMING`].
    commits: Vec<GitCommitInfo>,
    /// Documents the incoming commits change that this folder changed too; `None` when that could
    /// not be compared, as between two histories with no common commit.
    shared: Option<Vec<SharedDocument>>,
}

#[tauri::command(async)]
pub fn git_incoming(vault_path: String) -> Result<GitIncoming, String> {
    actor_kit::blocking::in_place(|| {
        let vault_dir = GrantedVault::named_or_code(&vault_path)?;
        let repo_root = require_repo_root(&vault_dir)?;
        let vault_spec = vault_pathspec(&repo_root, &vault_dir);
        let Some(upstream) = get_upstream_ref(&repo_root)? else {
            return Ok(GitIncoming::default());
        };
        let known = GitIncoming {
            upstream: Some(upstream),
            last_check: last_check(&repo_root),
            ..GitIncoming::default()
        };
        let Some(ends) = Ends::read(&repo_root) else {
            return Ok(known);
        };
        let range = format!("{}..{}", ends.head, ends.upstream);
        let commits = read_history(
            &repo_root,
            &vault_dir,
            &vault_spec,
            Some(&range),
            MAX_INCOMING,
        )?;
        let is_whole = commits.len() < MAX_INCOMING as usize;
        Ok(GitIncoming {
            total: count_commits(&repo_root, &range, "."),
            in_folder: if is_whole {
                Some(commits.len())
            } else {
                count_commits(&repo_root, &range, &vault_spec)
            },
            shared: if commits.is_empty() {
                Some(Vec::new())
            } else {
                shared_documents(&repo_root, &vault_spec, &ends)?
            },
            commits,
            ..known
        })
    })
}

/// The two commits compared, read once so a fetch meanwhile cannot mix two answers.
struct Ends {
    head: String,
    upstream: String,
}

impl Ends {
    fn read(repo_root: &Path) -> Option<Self> {
        let out = run_git(repo_root, &["rev-parse", "HEAD", "@{upstream}"]).ok()?;
        let mut lines = out.stdout.lines().map(str::to_string);
        let ends = Self {
            head: lines.next()?,
            upstream: lines.next()?,
        };
        out.success.then_some(ends)
    }
}

fn count_commits(repo_root: &Path, range: &str, pathspec: &str) -> Option<usize> {
    let mut args = vec!["rev-list", "--count", range];
    // Any pathspec, the whole repository's too, drops commits that change no file.
    if pathspec != "." {
        args.extend(["--", pathspec]);
    }
    let out = run_git(repo_root, &args).ok().filter(|out| out.success)?;
    out.stdout.trim().parse().ok()
}

fn shared_documents(
    repo_root: &Path,
    vault_spec: &str,
    ends: &Ends,
) -> Result<Option<Vec<SharedDocument>>, String> {
    let (theirs, ours) = (
        changed_since_parting(repo_root, vault_spec, &ends.head, &ends.upstream),
        changed_since_parting(repo_root, vault_spec, &ends.upstream, &ends.head),
    );
    let (Some(theirs), Some(ours)) = (theirs, ours) else {
        return Ok(None);
    };
    let uncommitted: HashSet<String> = get_porcelain_status(repo_root, vault_spec)?
        .into_iter()
        .flat_map(|row| std::iter::once(row.path).chain(row.renamed_from))
        .collect();
    Ok(Some(
        theirs
            .into_iter()
            .map(|path| SharedDocument {
                committed_here: ours.contains(&path),
                uncommitted_here: uncommitted.contains(&path),
                path,
            })
            .filter(|document| document.committed_here || document.uncommitted_here)
            .collect(),
    ))
}

/// The folder's files `side` changed since the commit it and `other` last had in common. Without
/// `--no-renames` an edit here of a document renamed there would share no name.
fn changed_since_parting(
    repo_root: &Path,
    vault_spec: &str,
    other: &str,
    side: &str,
) -> Option<BTreeSet<String>> {
    let range = format!("{other}...{side}");
    let args = [
        "diff",
        "--name-only",
        "-z",
        "--no-renames",
        &range,
        "--",
        vault_spec,
    ];
    let out = run_git(repo_root, &args).ok().filter(|out| out.success)?;
    Some(
        out.stdout
            .split('\0')
            .filter(|path| !path.is_empty())
            .map(str::to_string)
            .collect(),
    )
}

/// The newest `FETCH_HEAD` that names the followed branch. Each worktree writes its own, and one
/// fetch moves the remote branches all of them read; a fetch of another branch renews the file and
/// says nothing about this one.
fn last_check(repo_root: &Path) -> Option<f64> {
    let checked = last_fetch_naming(repo_root, &FollowedBranch::read(repo_root)?)?;
    u64::try_from(checked.as_millis())
        .ok()
        .map(answer_format::number::nearest)
}

/// When this computer last asked the remote about a branch.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum LastFetch {
    /// The branch follows no remote and the repository has no `origin`.
    NoRemote,
    NeverRecorded,
    At(Duration),
}

/// Of `branch`, whether it is checked out or not: by the remote branch it follows, else the one of
/// its name on `origin`.
pub(super) fn last_fetch_of(repo_root: &Path, branch: &str) -> LastFetch {
    let Some(followed) = FollowedBranch::of(repo_root, branch) else {
        return LastFetch::NoRemote;
    };
    last_fetch_naming(repo_root, &followed).map_or(LastFetch::NeverRecorded, LastFetch::At)
}

fn last_fetch_naming(repo_root: &Path, followed: &FollowedBranch) -> Option<Duration> {
    let args = ["rev-parse", "--path-format=absolute", "--git-common-dir"];
    let out = run_git(repo_root, &args).ok().filter(|out| out.success)?;
    let common = PathBuf::from(out.stdout.trim_end_matches(['\n', '\r']));
    let worktrees = fs::read_dir(common.join("worktrees"))
        .into_iter()
        .flatten()
        .flatten()
        .map(|worktree| worktree.path());
    std::iter::once(common)
        .chain(worktrees)
        .map(|folder| folder.join("FETCH_HEAD"))
        .filter(|record| followed.is_named_in(record))
        .filter_map(|record| {
            let written = fs::metadata(record).ok()?.modified().ok()?;
            written.duration_since(UNIX_EPOCH).ok()
        })
        .max()
}

/// A line of `FETCH_HEAD` is a commit, a mark and `branch '<name>' of <address>`; a repository with
/// 1,000 remote branches writes some 150 KB.
const MAX_FETCH_RECORD_BYTES: u64 = 4 * 1024 * 1024;

struct FollowedBranch {
    /// `branch '<name>' of `, as `FETCH_HEAD` words it.
    wording: String,
    address: String,
}

impl FollowedBranch {
    fn read(repo_root: &Path) -> Option<Self> {
        let format = "--format=%(HEAD)%00%(upstream:remotename)%00%(upstream:remoteref)";
        let out = run_git(repo_root, &["for-each-ref", format, "refs/heads"])
            .ok()
            .filter(|out| out.success)?;
        let checked_out = out
            .stdout
            .lines()
            .find_map(|line| line.strip_prefix("*\0"))?;
        let (remote, branch) = checked_out.split_once('\0')?;
        Self::on(repo_root, remote, branch)
    }

    fn of(repo_root: &Path, branch: &str) -> Option<Self> {
        let format = "--format=%(upstream:remotename)%00%(upstream:remoteref)";
        let local = format!("refs/heads/{branch}");
        let out = run_git(repo_root, &["for-each-ref", format, &local]).ok()?;
        let follows = out
            .stdout
            .lines()
            .next()
            .and_then(|line| line.split_once('\0'))
            .and_then(|(remote, followed)| Self::on(repo_root, remote, followed));
        follows.or_else(|| Self::on(repo_root, "origin", &local))
    }

    fn on(repo_root: &Path, remote: &str, branch: &str) -> Option<Self> {
        Some(Self {
            wording: format!("branch '{}' of ", branch.strip_prefix("refs/heads/")?),
            address: comparable_address(&get_remote_url(repo_root, remote).ok()??).to_string(),
        })
    }

    fn is_named_in(&self, record: &Path) -> bool {
        let is_readable = fs::metadata(record)
            .is_ok_and(|written| written.is_file() && written.len() <= MAX_FETCH_RECORD_BYTES);
        is_readable
            && fs::read(record).is_ok_and(|written| {
                String::from_utf8_lossy(&written).lines().any(|line| {
                    line.split('\t')
                        .nth(2)
                        .and_then(|named| named.strip_prefix(&self.wording))
                        .is_some_and(|address| comparable_address(address) == self.address)
                })
            })
    }
}

/// An address without what `FETCH_HEAD` leaves out of it: who signs in, and a closing `/` or
/// `.git`.
fn comparable_address(address: &str) -> &str {
    let after_scheme = address.split_once("://").map_or(address, |(_, rest)| rest);
    let host_end = after_scheme.find(['/', '\\']).unwrap_or(after_scheme.len());
    let sign_in = after_scheme
        .get(..host_end)
        .and_then(|host| host.rfind('@'))
        .map_or(0, |at| at + 1);
    let place = after_scheme
        .get(sign_in..)
        .unwrap_or_default()
        .trim_end_matches('/');
    place.strip_suffix(".git").unwrap_or(place)
}
