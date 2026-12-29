//! Which commit wrote each line that still stands in a file, and what those commits said.

use crate::commit_message::MessageBody;
use crate::repo_path::RepoPath;
use crate::repository::{CommitId, GitReadError, MAX_BATCH_OUTPUT, READ_TIMEOUT, Repository};

/// A file of a commit's tree.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileAt {
    pub path: String,
    pub bytes: u64,
}

/// A run of lines of one file that a commit wrote and that still stand.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StandingLines {
    pub commit: CommitId,
    /// The first of them is line 1 of the file.
    pub first: u64,
    pub count: u64,
}

/// A commit as its author described it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WrittenCommit {
    pub commit: CommitId,
    /// The commit time, `%cI`.
    pub committed_at: String,
    pub subject: String,
    pub body: MessageBody,
    /// Every file it changed, by the name each had after it; none for a merge.
    pub files: Vec<String>,
}

/// Starts a commit in the output of [`Repository::written_commits`]; its files follow.
const RECORD_START: char = '\u{1e}';
const FIELD: char = '\u{1f}';
const COMMIT_FORMAT: &str = "--format=%x1e%H%x1f%cI%x1f%an%x1f%s%x1f%b";

/// Git reads the names file of the working tree whole before it tells who wrote a line.
const LONGEST_NAMES: u64 = 1024 * 1024;

impl Repository {
    /// Fails where [`Self::standing_lines`] would not end or fill the memory: `.mailmap` is a pipe, or endless. A
    /// link in its place is not followed by Git.
    pub fn can_tell_writers(&self) -> Result<(), GitReadError> {
        let is_endless =
            std::fs::symlink_metadata(self.folder().join(".mailmap")).is_ok_and(|names| {
                !names.is_symlink() && (!names.is_file() || names.len() > LONGEST_NAMES)
            });
        if !is_endless {
            return Ok(());
        }
        Err(GitReadError::Failed {
            subcommand: "blame".to_string(),
            message: "the .mailmap here is no file that Git could end reading".to_string(),
        })
    }

    /// The files below `places` in the tree of `at`; links and nested repositories are left out.
    pub fn files_at(
        &self,
        at: &CommitId,
        places: &[RepoPath],
    ) -> Result<Vec<FileAt>, GitReadError> {
        let mut args = vec![
            "ls-tree",
            "-r",
            "-z",
            "-l",
            "--full-tree",
            at.as_str(),
            "--",
        ];
        // `ls-tree` takes the root as no path at all.
        if !places.contains(&RepoPath::root()) {
            args.extend(places.iter().map(RepoPath::as_str));
        }
        let args: Vec<String> = args.into_iter().map(str::to_string).collect();
        let told = self.succeeded_within(&args, MAX_BATCH_OUTPUT, READ_TIMEOUT)?;
        Ok(parse_tree(&told.stdout_text()))
    }

    /// Who wrote each line of `path` as it stands at `at`, a change of blanks alone not counted: every
    /// line is in one run, and the runs are in no order.
    pub fn standing_lines(
        &self,
        at: &CommitId,
        path: &RepoPath,
    ) -> Result<Vec<StandingLines>, GitReadError> {
        let args = [
            "blame",
            "-w",
            "--incremental",
            at.as_str(),
            "--",
            path.as_str(),
        ];
        Ok(parse_blame(&self.succeeded_read(&args)?.stdout_text()))
    }

    /// What each of `commits` said, in their order.
    pub fn written_commits(
        &self,
        commits: &[CommitId],
    ) -> Result<Vec<WrittenCommit>, GitReadError> {
        if commits.is_empty() {
            return Ok(Vec::new());
        }
        let args = [
            "log",
            "--stdin",
            "--no-walk=unsorted",
            "-z",
            "--name-only",
            "--no-renames",
            COMMIT_FORMAT,
        ];
        let named: String = commits
            .iter()
            .map(|one| format!("{}\n", one.as_str()))
            .collect();
        Ok(parse_commits(&self.history_read(&args, &named)?))
    }

    /// The newest `limit` commits before and at `from` that are no merge, newest first.
    pub fn newest_commits(
        &self,
        from: &CommitId,
        limit: usize,
    ) -> Result<Vec<WrittenCommit>, GitReadError> {
        self.commits_before(from, limit, &[])
    }

    /// The same of those whose message has every one of `words` in it, in small or capital letters. Git looks
    /// through a message line by line, so words that follow each other may stand on two lines.
    pub fn newest_commits_saying(
        &self,
        from: &CommitId,
        words: &[&str],
        limit: usize,
    ) -> Result<Vec<WrittenCommit>, GitReadError> {
        // Git reads each line of a pattern as a pattern of its own.
        let patterns: Vec<String> = words
            .iter()
            .map(|word| format!("--grep={}", word.replace(char::is_control, " ")))
            .collect();
        let mut looked_for = vec!["--regexp-ignore-case", "--fixed-strings", "--all-match"];
        looked_for.extend(patterns.iter().map(String::as_str));
        self.commits_before(from, limit, &looked_for)
    }

    fn commits_before(
        &self,
        from: &CommitId,
        limit: usize,
        which: &[&str],
    ) -> Result<Vec<WrittenCommit>, GitReadError> {
        let limit = format!("--max-count={limit}");
        let mut args = vec![
            "log",
            "--stdin",
            "--no-merges",
            limit.as_str(),
            "-z",
            "--name-only",
            "--no-renames",
            COMMIT_FORMAT,
        ];
        args.extend(which);
        let from = format!("{}\n", from.as_str());
        Ok(parse_commits(&self.history_read(&args, &from)?))
    }
}

/// `<mode> blob <id> <size>\t<path>`, each ended by a NUL.
fn parse_tree(text: &str) -> Vec<FileAt> {
    let files = text.split('\0').filter_map(|entry| {
        let (about, path) = entry.split_once('\t')?;
        let mut about = about.split_ascii_whitespace();
        let is_file = about.next()?.starts_with("100");
        let bytes = about.nth(2)?.parse().ok()?;
        is_file.then(|| FileAt {
            path: path.to_string(),
            bytes,
        })
    });
    files.collect()
}

/// `<commit> <line then> <line now> <lines>` starts each run; every other line tells of its commit.
fn parse_blame(text: &str) -> Vec<StandingLines> {
    let runs = text.lines().filter_map(|line| {
        let words: Vec<&str> = line.split(' ').collect();
        let [commit, _, first, count] = words.as_slice() else {
            return None;
        };
        Some(StandingLines {
            commit: CommitId::new(commit)?,
            first: first.parse().ok()?,
            count: count.parse().ok()?,
        })
    });
    runs.collect()
}

/// A message holds no NUL, so a commit is one token and each of its files another.
fn parse_commits(text: &str) -> Vec<WrittenCommit> {
    let mut commits: Vec<WrittenCommit> = Vec::new();
    for token in text.split('\0') {
        if let Some(commit) = token.strip_prefix(RECORD_START).and_then(parse_commit) {
            commits.push(commit);
            continue;
        }
        let file = token.trim_start_matches('\n');
        if let Some(commit) = commits.last_mut().filter(|_| !file.is_empty()) {
            commit.files.push(file.to_string());
        }
    }
    commits
}

fn parse_commit(record: &str) -> Option<WrittenCommit> {
    let mut fields = record.splitn(5, FIELD);
    let commit = CommitId::new(fields.next()?)?;
    let committed_at = fields.next()?.to_string();
    let author = fields.next()?;
    let subject = fields.next()?.to_string();
    let body = MessageBody::read(fields.next()?, author);
    Some(WrittenCommit {
        commit,
        committed_at,
        subject,
        body,
        files: Vec::new(),
    })
}
