//! The commits whose lines still stand in a part of the code.

use std::cmp::Reverse;
use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};

use hardened_git::{
    BlobAt, CommitId, FileAt, GitReadError, GitRunError, RepoPath, StandingLines, WrittenCommit,
    ending_by, last_moment,
};
use rayon::prelude::*;
use repository_survey::names_written_code;

use crate::at::At;
use crate::said::Said;
use crate::shape::{LineShape, shapes_of};

/// Files of one part that are read, the largest first.
pub const MOST_FILES: usize = 200;
/// A longer file is made by a program or is data.
pub(crate) const LONGEST_FILE: u64 = 1024 * 1024;
/// Commits of one part whose messages are read, those with the most lines first.
const MOST_COMMITS: usize = 400;

/// A part of the code.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Part {
    /// These files, and all below these folders.
    Below(Vec<RepoPath>),
    /// The files that lie in one folder itself.
    Folder(RepoPath),
}

impl Part {
    fn files(&self, at: &At) -> Result<Vec<FileAt>, GitReadError> {
        let (repository, at) = (&at.repository, &at.commit);
        match self {
            Self::Below(places) if places.is_empty() => Ok(Vec::new()),
            Self::Below(places) => repository.files_at(at, places),
            Self::Folder(folder) => {
                let mut files = repository.files_at(at, std::slice::from_ref(folder))?;
                files.retain(|file| folder_of(&file.path) == folder.as_str());
                Ok(files)
            }
        }
    }
}

/// Why a part of the code is as it is.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Standing {
    /// Files of code that were read.
    pub files: usize,
    /// Files of code that were not: too many, too long, or refused by Git.
    pub files_unread: usize,
    /// The lines of the files that were read.
    pub lines: u64,
    /// Every commit that wrote one of them, up to a limit; the one with the most lines first.
    pub changes: Vec<Change>,
    /// Lines are older than the history that was cloned, so nothing says who wrote them.
    pub is_cut: bool,
}

/// A commit whose lines still stand, and what it said.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Change {
    pub commit: CommitId,
    pub committed_at: String,
    pub said: Said,
    pub left: Left,
}

/// What of a commit still stands in the files that were read.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Left {
    pub lines: u64,
    /// Where they are, the file with the most first.
    pub files: Vec<LinesIn>,
    /// The form of those lines in the order of `files`, [`crate::MOST_SHAPES`] at most; none where the text
    /// could not be read.
    pub shapes: Vec<LineShape>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LinesIn {
    pub path: String,
    pub lines: u64,
}

/// The commits behind the code of `part` as it was at `at`. Each run of Git ends by the moment its caller
/// set ([`ending_by`]). O(files × their history), and one read of the messages.
pub fn standing_at(at: &At, part: &Part) -> Result<Standing, GitReadError> {
    let mut files = part.files(at)?;
    files.retain(|file| names_written_code(&file.path));
    let all = files.len();
    let read = ReadFiles::of(at, chosen(files))?;
    let mut runs_by: HashMap<CommitId, Vec<Run>> = HashMap::new();
    for (commit, run) in read.runs() {
        runs_by.entry(commit.clone()).or_default().push(run);
    }
    let mut commits: Vec<(CommitId, u64)> = runs_by
        .iter()
        .map(|(commit, runs)| (commit.clone(), lines_in(runs)))
        .collect();
    commits.sort_by_cached_key(|(commit, lines)| (Reverse(*lines), commit.as_str().to_string()));
    let lines = commits.iter().map(|(_, lines)| lines).sum();
    let known = commits.len();
    commits.retain(|(commit, _)| !at.is_cut(commit));
    let is_cut = commits.len() < known;
    commits.truncate(MOST_COMMITS);
    let named: Vec<CommitId> = commits.into_iter().map(|(commit, _)| commit).collect();
    let written = at.repository.written_commits(&named)?;
    let changes = written.into_iter().filter_map(|commit| {
        let left = read.left(runs_by.remove(&commit.commit)?);
        (left.lines > 0).then(|| Change::of(commit, left))
    });
    Ok(Standing {
        files: read.files.len(),
        files_unread: all - read.files.len(),
        lines,
        changes: changes.collect(),
        is_cut,
    })
}

/// Every folder that holds a file of code itself, by name.
pub fn folders_of_code(at: &At) -> Result<Vec<String>, GitReadError> {
    let files = at.repository.files_at(&at.commit, &[RepoPath::root()])?;
    let code = files.iter().filter(|file| names_written_code(&file.path));
    let mut folders: Vec<String> = code.map(|file| folder_of(&file.path).to_string()).collect();
    folders.sort_unstable();
    folders.dedup();
    Ok(folders)
}

/// `.` for a file at the top.
pub fn folder_of(path: &str) -> &str {
    path.rsplit_once('/').map_or(".", |(folder, _)| folder)
}

impl Change {
    fn of(commit: WrittenCommit, left: Left) -> Self {
        Self {
            said: Said::read(&commit.subject, &commit.body.text),
            commit: commit.commit,
            committed_at: commit.committed_at,
            left,
        }
    }
}

fn worded_lines(text: &[u8]) -> Vec<bool> {
    let lines = text.split(|byte| *byte == b'\n');
    lines
        .map(|line| {
            line.iter()
                .any(|byte| byte.is_ascii_alphanumeric() || !byte.is_ascii())
        })
        .collect()
}

fn chosen(mut files: Vec<FileAt>) -> Vec<RepoPath> {
    files.retain(|file| file.bytes <= LONGEST_FILE);
    files.sort_by_cached_key(|file| (Reverse(file.bytes), file.path.clone()));
    files.truncate(MOST_FILES);
    let named = files.iter();
    named
        .filter_map(|file| RepoPath::from_parts(file.path.split('/')))
        .collect()
}

/// Lines of one of the files that were read.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct Run {
    pub(crate) file: usize,
    pub(crate) first: u64,
    pub(crate) count: u64,
}

pub(crate) fn lines_in(runs: &[Run]) -> u64 {
    runs.iter().map(|run| run.count).sum()
}

/// Files with the commit behind each of their lines.
pub(crate) struct ReadFiles {
    pub(crate) files: Vec<(RepoPath, Vec<StandingLines>)>,
    /// In the order of the files. A picture alone is made of them, so none is no failure.
    texts: Vec<Option<Vec<u8>>>,
    /// Of each text, which of its lines have a letter or a digit.
    worded: Vec<Option<Vec<bool>>>,
}

impl ReadFiles {
    /// Of each file that Git answers for, all of which stand at `at`. It fails where Git refuses every one, as in
    /// a clone that holds no older contents, and where a run was ended for its time.
    pub(crate) fn of(at: &At, files: Vec<RepoPath>) -> Result<Self, GitReadError> {
        let (repository, at) = (&at.repository, &at.commit);
        let until = last_moment();
        let refused: Mutex<Option<GitReadError>> = Mutex::new(None);
        let read: Vec<Option<(RepoPath, Vec<StandingLines>)>> = files
            .into_par_iter()
            .map(|file| {
                ending_by(until, || match repository.standing_lines(at, &file) {
                    Ok(runs) => Ok(Some((file, runs))),
                    Err(GitReadError::Run(GitRunError::OutputTooLarge)) => Ok(None),
                    Err(error @ GitReadError::Failed { .. }) => {
                        *refused.lock().unwrap_or_else(PoisonError::into_inner) = Some(error);
                        Ok(None)
                    }
                    Err(ended) => Err(ended),
                })
            })
            .collect::<Result<_, _>>()?;
        let files: Vec<(RepoPath, Vec<StandingLines>)> = read.into_iter().flatten().collect();
        let refused = refused.into_inner().unwrap_or_else(PoisonError::into_inner);
        if let Some(error) = refused.filter(|_| files.is_empty()) {
            return Err(error);
        }
        let named: Vec<BlobAt> = files
            .iter()
            .map(|(path, _)| BlobAt {
                commit: at.clone(),
                path: path.clone(),
            })
            .collect();
        let texts = repository.blobs(&named).unwrap_or_default();
        let worded = texts.iter().map(|text| text.as_deref().map(worded_lines));
        Ok(Self {
            worded: worded.collect(),
            files,
            texts,
        })
    }

    /// Lines that could not be read are taken to.
    fn holds_a_word(&self, run: Run) -> bool {
        let Some(Some(worded)) = self.worded.get(run.file) else {
            return true;
        };
        let before = usize::try_from(run.first.saturating_sub(1)).unwrap_or(usize::MAX);
        let count = usize::try_from(run.count).unwrap_or(usize::MAX);
        worded.iter().skip(before).take(count).any(|has| *has)
    }

    pub(crate) fn runs(&self) -> impl Iterator<Item = (&CommitId, Run)> {
        let files = self.files.iter().enumerate();
        files.flat_map(|(file, (_, runs))| {
            runs.iter().map(move |run| {
                let its = Run {
                    file,
                    first: run.first,
                    count: run.count,
                };
                (&run.commit, its)
            })
        })
    }

    /// What `runs`, all of one commit, come to: nothing where only brackets and blank lines are left.
    pub(crate) fn left(&self, mut runs: Vec<Run>) -> Left {
        if !runs.iter().any(|run| self.holds_a_word(*run)) {
            return Left::default();
        }
        runs.sort_unstable();
        let mut by_file: Vec<&[Run]> = runs.chunk_by(|one, next| one.file == next.file).collect();
        by_file.sort_by_key(|runs| Reverse(lines_in(runs)));
        let files = by_file.iter().filter_map(|its| {
            let (path, _) = self.files.get(its.first()?.file)?;
            Some(LinesIn {
                path: path.as_str().to_string(),
                lines: lines_in(its),
            })
        });
        Left {
            lines: lines_in(&runs),
            files: files.collect(),
            shapes: shapes_of(&by_file, &self.texts),
        }
    }
}
