//! A commit that stands: what it holds beside what was shown, and the index after it.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use super::GitCommitAnswer;
use super::chosen::Chosen;
use super::entries::{Change, Index, changes, held_by, index_against, put_in_the_index};
use super::expected::Expected;
use crate::coded_error::coded;
use crate::git::repo::get_head_hash;
use crate::git::repository_files::printed;

/// The commit made on `before`, `None` while there is none, or none that `is_ours`. A hook may have
/// replaced it since, and another program may have made the next one.
pub(super) fn commit_after(
    repo_root: &Path,
    before: Option<&str>,
    is_ours: impl Fn(&str) -> bool,
) -> Result<Option<String>, String> {
    let now = get_head_hash(repo_root);
    if now.as_deref() == before {
        return Ok(None);
    }
    let now = now.ok_or_else(|| coded("git-command-failed", "HEAD"))?;
    let range = before.map_or_else(|| now.clone(), |before| format!("{before}..{now}"));
    let list = ["rev-list", "--first-parent", "--parents", &range, "--"];
    let list = String::from_utf8_lossy(&printed(repo_root, &list, b"")?).into_owned();
    let first = list.lines().last().and_then(|line| {
        let mut names = line.split(' ');
        let commit = names.next()?;
        (names.next() == before).then(|| commit.to_string())
    });
    let commit = first.unwrap_or(now);
    Ok(is_ours(&commit).then_some(commit))
}

/// What the person is told of `commit`, once the index has what it holds. When that cannot be read
/// it is an error that says the commit was made: nobody may take it for one that holds only what was
/// chosen.
pub(super) fn answer(
    repo_root: &Path,
    before: Option<&str>,
    commit: &str,
    chosen: &Chosen,
    index: &Index,
    expected: &Expected,
    is_stopped: bool,
) -> Result<GitCommitAnswer, String> {
    let read = || -> Result<GitCommitAnswer, String> {
        let held = held_by(repo_root, before, commit)?;
        let held: BTreeMap<&str, &Change> = held.iter().map(|it| (it.path.as_str(), it)).collect();
        let names = chosen.names();
        let unlike = expected.unlike(repo_root, commit)?;
        let mut also: BTreeSet<&str> = unlike.iter().map(String::as_str).collect();
        also.extend(held.keys().filter(|name| !names.contains(*name)));
        let still_staged = tidy(repo_root, commit, |name| {
            let is_only_there = |change: &&Change| change.starts_from(index);
            names.contains(name) || held.get(name).is_some_and(is_only_there)
        })?;
        Ok(GitCommitAnswer::Committed {
            hash: commit.to_string(),
            files: chosen.files_named(held.keys().copied()).len(),
            also_held: chosen.files_named(also),
            stopped: is_stopped,
            still_staged,
        })
    };
    read().map_err(|error| coded("commit-made-not-compared", error))
}

/// Sets the names that `is_of_the_commit` to what `commit` holds. Git leaves a file that a hook
/// edited as it was before the hook, and one that a hook added out of the index, so that the next
/// commit anybody makes would take both changes back. Answers the names that another Git kept as they
/// were.
fn tidy(
    repo_root: &Path,
    commit: &str,
    is_of_the_commit: impl Fn(&str) -> bool,
) -> Result<Vec<String>, String> {
    let differ = changes(&printed(repo_root, &index_against(commit), b"")?)?;
    let behind: Vec<&Change> = differ
        .iter()
        .filter(|change| is_of_the_commit(&change.path))
        .collect();
    let lines: Vec<u8> = behind
        .iter()
        .flat_map(|change| change.old.line(&change.path))
        .collect();
    if lines.is_empty() || put_in_the_index(repo_root, &lines).is_ok() {
        return Ok(Vec::new());
    }
    Ok(behind.iter().map(|change| change.path.clone()).collect())
}
