//! Git as one question runs it: one process at a time, within a deadline, counted.

use std::cell::Cell;
use std::ffi::OsString;
use std::path::Path;
use std::time::{Duration, Instant};

use hardened_git::{GitInvocation, GitRunError, run_git};

/// Lists of names and numbers.
const MOST_OUTPUT: usize = 64 * 1024 * 1024;

/// What one question may spend.
#[derive(Debug, Clone, Copy)]
pub struct Limits {
    pub each_run: Duration,
    pub whole_question: Duration,
    /// Files looked at in one worktree; the names past them are counted alone.
    pub files: usize,
    /// Bytes read of all the new files of one worktree.
    pub bytes_of_new_files: u64,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            each_run: Duration::from_secs(5),
            whole_question: Duration::from_secs(15),
            files: 20_000,
            bytes_of_new_files: 64 * 1024 * 1024,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum NoAnswer {
    /// It took too long or said too much.
    TooMuch,
    Refused,
}

pub(crate) struct Git {
    environment: Vec<(OsString, OsString)>,
    each_run: Duration,
    until: Instant,
    runs: Cell<usize>,
}

impl Git {
    pub(crate) fn new(environment: Vec<(OsString, OsString)>, limits: Limits) -> Self {
        Self {
            environment,
            each_run: limits.each_run,
            until: Instant::now() + limits.whole_question,
            runs: Cell::new(0),
        }
    }

    pub(crate) fn is_out_of_time(&self) -> bool {
        Instant::now() >= self.until
    }

    pub(crate) fn runs(&self) -> usize {
        self.runs.get()
    }

    /// What Git printed in `folder`, and its exit code.
    pub(crate) fn ended<S: AsRef<str>>(
        &self,
        folder: &Path,
        args: &[S],
        stdin: Option<&[u8]>,
    ) -> Result<(Option<i32>, Vec<u8>), NoAnswer> {
        let left = self.until.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return Err(NoAnswer::TooMuch);
        }
        self.runs.set(self.runs.get() + 1);
        let args: Vec<String> = args.iter().map(|arg| arg.as_ref().to_string()).collect();
        let mut invocation = GitInvocation::new(folder, &args);
        invocation.max_output = MOST_OUTPUT;
        invocation.timeout = self.each_run.min(left);
        invocation.stdin = stdin;
        invocation.environment = Some(self.environment.clone());
        match run_git(invocation) {
            Ok(output) => Ok((output.code, output.stdout)),
            Err(GitRunError::OutputTooLarge | GitRunError::TimedOut) => Err(NoAnswer::TooMuch),
            Err(_) => Err(NoAnswer::Refused),
        }
    }

    /// What Git printed when it exited 0.
    pub(crate) fn printed<S: AsRef<str>>(
        &self,
        folder: &Path,
        args: &[S],
        stdin: Option<&[u8]>,
    ) -> Result<Vec<u8>, NoAnswer> {
        match self.ended(folder, args, stdin)? {
            (Some(0), printed) => Ok(printed),
            _ => Err(NoAnswer::Refused),
        }
    }

    pub(crate) fn lines<S: AsRef<str>>(
        &self,
        folder: &Path,
        args: &[S],
    ) -> Result<Vec<String>, NoAnswer> {
        let printed = self.printed(folder, args, None)?;
        Ok(text(&printed).lines().map(str::to_string).collect())
    }
}

pub(crate) fn text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

/// The fields of an answer to `-z`.
pub(crate) fn fields(printed: &[u8]) -> impl Iterator<Item = String> {
    let printed = printed.strip_suffix(b"\0").unwrap_or(printed);
    let fields = printed.split(|byte| *byte == 0).map(text);
    fields.filter(|_| !printed.is_empty())
}
