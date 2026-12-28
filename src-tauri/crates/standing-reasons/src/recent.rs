//! The newest commits that said why, and what is left of each.

use std::collections::HashMap;

use hardened_git::{CommitId, GitReadError, RepoPath, Repository, WrittenCommit};
use repository_survey::names_written_code;

use crate::said::Said;
use crate::standing::{Left, ReadFiles, Run};

/// A commit that said why it changed code.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecentReason {
    pub commit: CommitId,
    pub committed_at: String,
    pub said: Said,
    /// The files of code it changed, by the names they had then.
    pub files: Vec<RepoPath>,
}

/// Those among the newest `commits` before and at `at` that said why, newest first.
pub fn recent_reasons(
    repository: &Repository,
    at: &CommitId,
    commits: usize,
) -> Result<Vec<RecentReason>, GitReadError> {
    let newest = repository.newest_commits(at, commits)?;
    Ok(newest.into_iter().filter_map(RecentReason::of).collect())
}

/// Those among the newest `commits` with `words` in their message whose title or reason has them, newest first.
pub fn reasons_saying(
    repository: &Repository,
    at: &CommitId,
    words: &str,
    commits: usize,
) -> Result<Vec<RecentReason>, GitReadError> {
    let newest = repository.newest_commits_saying(at, words, commits)?;
    let reasons = newest.into_iter().filter_map(RecentReason::of);
    Ok(reasons.filter(|one| one.said.has(words)).collect())
}

impl RecentReason {
    fn of(commit: WrittenCommit) -> Option<Self> {
        let said = Said::read(&commit.subject, &commit.body.text);
        let code = commit.files.iter().filter(|file| names_written_code(file));
        let files: Vec<RepoPath> = code
            .filter_map(|file| RepoPath::from_parts(file.split('/')))
            .collect();
        (said.gives_a_reason() && !files.is_empty()).then_some(Self {
            commit: commit.commit,
            committed_at: commit.committed_at,
            said,
            files,
        })
    }
}

/// What is left at `at` of each commit in the files beside it, in their order. A file that is gone holds nothing.
/// O(files × their history).
pub fn left_of(
    repository: &Repository,
    at: &CommitId,
    asked: &[(CommitId, Vec<RepoPath>)],
) -> Result<Vec<Left>, GitReadError> {
    let mut files: Vec<RepoPath> = asked.iter().flat_map(|(_, files)| files).cloned().collect();
    files.sort_unstable_by(|one, other| one.as_str().cmp(other.as_str()));
    files.dedup();
    let read = ReadFiles::of(repository, at, files)?;
    let mut runs_by: HashMap<(&CommitId, &str), Vec<Run>> = HashMap::new();
    for (commit, run) in read.runs() {
        if let Some((file, _)) = read.files.get(run.file) {
            runs_by
                .entry((commit, file.as_str()))
                .or_default()
                .push(run);
        }
    }
    let left = asked.iter().map(|(commit, files)| {
        let its = files
            .iter()
            .filter_map(|file| runs_by.get(&(commit, file.as_str())));
        read.left(its.flatten().copied().collect())
    });
    Ok(left.collect())
}
