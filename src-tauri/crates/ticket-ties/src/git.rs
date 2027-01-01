use std::path::Path;
use std::time::Duration;

use hardened_git::{GitInvocation, GitRunError, run_git};

pub(crate) const LONGEST: Duration = Duration::from_secs(120);

/// Why Git told nothing of some tickets.
#[derive(Debug, thiserror::Error)]
pub enum GitFailed {
    #[error(transparent)]
    Run(#[from] GitRunError),
    /// What it printed may name a file of the person, so that is told nobody.
    #[error("git ended with an error")]
    Ended,
    /// So many pairs of commits it has. After [`Self::MOST_BROKEN`] of them the rest was not asked for.
    #[error("git could not compare {0} pairs of commits it has")]
    Compare(usize),
    #[error("git answered something else than was asked")]
    NotAnAnswer,
}

impl GitFailed {
    /// To find one broken pair among 4096 takes up to 24 runs of Git, so one look takes some 120 at most: about
    /// a second. A repository has none, or has lost far more than a look could go through.
    pub(crate) const MOST_BROKEN: usize = 5;

    pub(crate) fn is_stop(&self) -> bool {
        matches!(self, Self::Run(GitRunError::Stopped))
    }

    /// Whether a part of the question may be answered where the whole was not.
    pub(crate) fn is_of_one_part(&self) -> bool {
        matches!(
            self,
            Self::Run(GitRunError::OutputTooLarge) | Self::Ended | Self::NotAnAnswer
        )
    }
}

pub(crate) struct Git<'a> {
    pub folder: &'a Path,
    pub stop: &'a dyn Fn() -> bool,
}

impl Git<'_> {
    pub(crate) fn bytes(
        &self,
        args: &[&str],
        stdin: &str,
        most: usize,
    ) -> Result<Vec<u8>, GitFailed> {
        let args: Vec<String> = args.iter().map(ToString::to_string).collect();
        let mut invocation = GitInvocation::new(self.folder, &args);
        invocation.max_output = most;
        invocation.timeout = LONGEST;
        invocation.stop = Some(self.stop);
        invocation.stdin = Some(stdin.as_bytes());
        let output = run_git(invocation)?;
        if output.success() {
            Ok(output.stdout)
        } else {
            Err(GitFailed::Ended)
        }
    }

    pub(crate) fn text(
        &self,
        args: &[&str],
        stdin: &str,
        most: usize,
    ) -> Result<String, GitFailed> {
        let printed = self.bytes(args, stdin, most)?;
        Ok(String::from_utf8(printed)
            .unwrap_or_else(|error| String::from_utf8_lossy(error.as_bytes()).into_owned()))
    }
}
