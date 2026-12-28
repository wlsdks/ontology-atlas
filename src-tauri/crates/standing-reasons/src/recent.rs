//! The newest commits that said why, and what is left of each.

use std::collections::{HashMap, HashSet};

use hardened_git::{CommitId, GitReadError, RepoPath, WrittenCommit};
use repository_survey::names_written_code;

use crate::at::At;
use crate::said::Said;
use crate::standing::{LONGEST_FILE, Left, ReadFiles, Run};

/// Files whose lines are read for one answer, those of the first asked first.
const MOST_FILES: usize = 600;
/// Of the words that are looked for.
const MOST_WORDS: usize = 12;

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
pub fn recent_reasons(at: &At, commits: usize) -> Result<Vec<RecentReason>, GitReadError> {
    let newest = at.repository.newest_commits(&at.commit, commits)?;
    Ok(reasons_of(at, newest).collect())
}

fn reasons_of(at: &At, commits: Vec<WrittenCommit>) -> impl Iterator<Item = RecentReason> {
    let known = commits
        .into_iter()
        .filter(|commit| !at.is_cut(&commit.commit));
    known.filter_map(RecentReason::of)
}

/// Those among the newest `commits` with `words` in their message whose title or reason has them, newest first.
pub fn reasons_saying(
    at: &At,
    words: &str,
    commits: usize,
) -> Result<Vec<RecentReason>, GitReadError> {
    let each: Vec<&str> = words.split_whitespace().take(MOST_WORDS).collect();
    if each.is_empty() {
        return Ok(Vec::new());
    }
    let newest = at
        .repository
        .newest_commits_saying(&at.commit, &each, commits)?;
    let reasons = reasons_of(at, newest);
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

/// What is left at `at` of each commit in the files beside it, in their order. A file that is gone, or too long to
/// read, holds nothing.
/// O(files × their history).
pub fn left_of(at: &At, asked: &[(CommitId, Vec<RepoPath>)]) -> Result<Vec<Left>, GitReadError> {
    let standing = at.repository.files_at(&at.commit, &[RepoPath::root()])?;
    let standing = standing.iter().filter(|file| file.bytes <= LONGEST_FILE);
    let mut unseen: HashSet<&str> = standing.map(|file| file.path.as_str()).collect();
    let files = asked.iter().flat_map(|(_, files)| files);
    let files = files.filter(|file| unseen.remove(file.as_str()));
    let read = ReadFiles::of(at, files.take(MOST_FILES).cloned().collect())?;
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
