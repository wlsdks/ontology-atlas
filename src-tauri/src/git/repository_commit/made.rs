//! A commit that stands: what it holds beside what was shown, and the index after it.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use act_door::Turn;

use super::chosen::Chosen;
use super::entries::{Change, Index, changes, held_by, index_against, put_in_the_index};
use super::expected::Expected;
use super::{GitCommitAnswer, Press};
use crate::coded_error::coded;
use crate::git::repo::read_head;
use crate::git::repository_files::printed;

/// As many of the newest commits as are looked at: other programs make few while this one runs, and
/// a branch that was switched to may have thousands that this one did not.
const MOST_LOOKED_AT: &str = "--max-count=20";

/// A commit that stands since the press.
pub(super) struct Since {
    pub(super) hash: String,
    pub(super) parents: Vec<String>,
    message: String,
}

impl Since {
    /// The commit it was made on, as Git compares it.
    pub(super) fn parent(&self) -> Option<&str> {
        self.parents.first().map(String::as_str)
    }

    /// Whether its message has the subject: a hook may add to a message, before it or after.
    pub(super) fn says(&self, subject: &str) -> bool {
        self.message.contains(subject)
    }

    /// Whether the subject is a whole line of its message.
    pub(super) fn has_the_line(&self, subject: &str) -> bool {
        self.message.lines().any(|line| line.trim() == subject)
    }
}

/// The commits of this branch that `before`, `None` before the first one, did not have; the newest
/// is first. A hook may have replaced the one of the press, and another program may have made more.
pub(super) fn commits_since(repo_root: &Path, before: Option<&str>) -> Result<Vec<Since>, String> {
    let now = read_head(repo_root)?;
    if now.as_deref() == before {
        return Ok(Vec::new());
    }
    let now = now.ok_or_else(|| coded("git-command-failed", "HEAD"))?;
    let range = before.map_or_else(|| now.clone(), |before| format!("{before}..{now}"));
    let list = [
        "log",
        "-z",
        "--first-parent",
        "--no-show-signature",
        "--encoding=UTF-8",
        "--format=%H%n%P%n%B",
        MOST_LOOKED_AT,
        &range,
        "--",
    ];
    let list = String::from_utf8_lossy(&printed(repo_root, &list, b"")?).into_owned();
    let since = list.split('\0').filter_map(|commit| {
        let (hash, rest) = commit.split_once('\n')?;
        let (parents, message) = rest.split_once('\n')?;
        Some(Since {
            hash: hash.to_string(),
            parents: parents.split_whitespace().map(str::to_string).collect(),
            message: message.to_string(),
        })
    });
    Ok(since.collect())
}

/// What the person is told of `commit`, once the index has what it holds.
pub(super) fn answer(
    press: &Press<'_>,
    before: Option<&str>,
    commit: &Since,
    chosen: &Chosen,
    index: &Index,
    expected: &Expected,
    is_stopped: bool,
) -> Result<GitCommitAnswer, String> {
    let repo_root = press.repo_root;
    // Another program's commit may lie between, and what that one holds is not in this one.
    let held = held_by(repo_root, commit.parent(), &commit.hash)?;
    let held: BTreeMap<&str, &Change> = held.iter().map(|it| (it.path.as_str(), it)).collect();
    let between = match commit.parent() {
        Some(parent) if before != Some(parent) => held_by(repo_root, before, parent)?,
        _ => Vec::new(),
    };
    let names = chosen.names();
    let unlike = expected.unlike(repo_root, &commit.hash)?;
    // The lines shown of a file that changed between are not those this commit changed.
    let between = between.iter().map(|it| it.path.as_str());
    let otherwise = unlike.iter().map(String::as_str).chain(between);
    let mut also: BTreeSet<&str> = otherwise.filter(|name| names.contains(name)).collect();
    also.extend(held.keys().filter(|name| !names.contains(*name)));
    let still_staged = tidy(press.turn, repo_root, Some(&commit.hash), |name| {
        let is_only_there = |change: &&Change| change.starts_from(index);
        names.contains(name) || held.get(name).is_some_and(is_only_there)
    })?;
    Ok(GitCommitAnswer::Committed {
        hash: commit.hash.clone(),
        files: chosen.files_named(held.keys().copied()).len(),
        also_held: chosen.files_named(also),
        stopped: is_stopped,
        still_staged,
    })
}

/// Sets the names that `is_of_the_commit` to what `HEAD` holds. Git leaves a file that a hook edited
/// as it was before the hook, and one that a hook added out of the index, so that the next commit
/// anybody makes would take both changes back. A name that `HEAD` holds otherwise than `commit` is of
/// a later one and stays. Answers the names that another Git kept as they were.
pub(super) fn tidy(
    turn: &Turn,
    repo_root: &Path,
    commit: Option<&str>,
    is_of_the_commit: impl Fn(&str) -> bool,
) -> Result<Vec<String>, String> {
    let head = read_head(repo_root)?.ok_or_else(|| coded("git-command-failed", "HEAD"))?;
    let later = match commit {
        Some(commit) if commit != head => held_by(repo_root, Some(commit), &head)?,
        _ => Vec::new(),
    };
    let later: BTreeSet<&str> = later.iter().map(|it| it.path.as_str()).collect();
    let differ = changes(&printed(repo_root, &index_against(&head), b"")?)?;
    let behind: Vec<&Change> = differ
        .iter()
        .filter(|change| is_of_the_commit(&change.path) && !later.contains(change.path.as_str()))
        .collect();
    let lines: Vec<u8> = behind
        .iter()
        .flat_map(|change| change.old.line(&change.path))
        .collect();
    if lines.is_empty() || put_in_the_index(turn, repo_root, &lines).is_ok() {
        return Ok(Vec::new());
    }
    Ok(behind.iter().map(|change| change.path.clone()).collect())
}
