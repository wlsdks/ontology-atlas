//! Git as one read runs it: hardened, within a deadline, counted.

use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use hardened_git::{GitInvocation, GitOutput, GitRunError, run_git};

/// A list of names, or the texts of the files of one pair.
const MAX_OUTPUT: usize = 64 * 1024 * 1024;

/// What one read may spend.
#[derive(Debug, Clone, Copy)]
pub struct Limits {
    /// Trial merges started in one read; answers kept from an earlier read are free. Every pair is
    /// tried, so twelve worktrees need 78.
    pub trials: usize,
    pub each_run: Duration,
    pub whole_read: Duration,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            trials: 200,
            each_run: Duration::from_secs(10),
            whole_read: Duration::from_secs(30),
        }
    }
}

/// `git version 2.54.0 (Apple Git-157)` as its first two numbers and the text a person would quote.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct GitVersion {
    major: u32,
    minor: u32,
    pub(crate) text: String,
}

impl GitVersion {
    pub(crate) fn parse(printed: &str) -> Option<Self> {
        let text = printed.trim().strip_prefix("git version ")?;
        let text = text.split_whitespace().next()?;
        let mut parts = text.split('.');
        Some(Self {
            major: parts.next()?.parse().ok()?,
            minor: parts.next()?.parse().ok()?,
            text: text.to_string(),
        })
    }

    pub(crate) fn is_at_least(&self, major: u32, minor: u32) -> bool {
        (self.major, self.minor) >= (major, minor)
    }
}

pub(crate) struct Git {
    root: PathBuf,
    environment: Vec<(OsString, OsString)>,
    each_run: Duration,
    until: Instant,
    runs: AtomicUsize,
    trials: AtomicUsize,
    unanswered: AtomicBool,
}

impl Git {
    pub(crate) fn new(
        root: &Path,
        environment: Vec<(OsString, OsString)>,
        limits: Limits,
        started: Instant,
    ) -> Self {
        Self {
            root: root.to_path_buf(),
            environment,
            each_run: limits.each_run,
            until: started + limits.whole_read,
            runs: AtomicUsize::new(0),
            trials: AtomicUsize::new(0),
            unanswered: AtomicBool::new(false),
        }
    }

    pub(crate) fn root(&self) -> &Path {
        &self.root
    }

    /// Runs in the repository's top folder.
    pub(crate) fn run(&self, args: &[&str], stdin: Option<&[u8]>) -> Result<GitOutput, NoAnswer> {
        self.run_in(&self.root, args, stdin, &[])
    }

    /// Runs in `folder` with `settings` added to the environment.
    pub(crate) fn run_in(
        &self,
        folder: &Path,
        args: &[&str],
        stdin: Option<&[u8]>,
        settings: &[(&str, &OsStr)],
    ) -> Result<GitOutput, NoAnswer> {
        let left = self.until.saturating_duration_since(Instant::now());
        if left.is_zero() {
            self.unanswered.store(true, Ordering::Relaxed);
            return Err(NoAnswer);
        }
        self.runs.fetch_add(1, Ordering::Relaxed);
        if args.contains(&"merge-tree") {
            self.trials.fetch_add(1, Ordering::Relaxed);
        }
        let args: Vec<String> = args.iter().map(|arg| (*arg).to_string()).collect();
        let mut environment = self.environment.clone();
        for (name, value) in settings {
            environment.retain(|(known, _)| known != name);
            environment.push((OsString::from(name), value.to_os_string()));
        }
        let mut invocation = GitInvocation::new(folder, &args);
        invocation.max_output = MAX_OUTPUT;
        invocation.timeout = Some(self.each_run.min(left));
        invocation.stdin = stdin;
        invocation.environment = Some(environment);
        run_git(invocation).map_err(|error| {
            if !matches!(error, GitRunError::OutputTooLarge) {
                self.unanswered.store(true, Ordering::Relaxed);
            }
            NoAnswer
        })
    }

    /// What a run printed when it exited 0.
    pub(crate) fn bytes(&self, args: &[&str]) -> Option<Vec<u8>> {
        let output = self.run(args, None).ok()?;
        output.success().then_some(output.stdout)
    }

    pub(crate) fn text(&self, args: &[&str]) -> Option<String> {
        self.bytes(args)
            .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
    }

    /// Whether some run never answered (not started, stopped by a deadline), so a missing answer
    /// says nothing about the repository.
    pub(crate) fn left_a_run_unanswered(&self) -> bool {
        self.unanswered.load(Ordering::Relaxed)
    }

    /// Whether the whole read has used its time, so a run without an answer says nothing about what
    /// it was asked.
    pub(crate) fn is_out_of_time(&self) -> bool {
        Instant::now() >= self.until
    }

    pub(crate) fn runs(&self) -> usize {
        self.runs.load(Ordering::Relaxed)
    }

    pub(crate) fn trials(&self) -> usize {
        self.trials.load(Ordering::Relaxed)
    }

    /// The person's own setting of `name`, when the process has one.
    pub(crate) fn inherited(&self, name: &str) -> Option<&OsStr> {
        self.environment
            .iter()
            .find(|(known, _)| known == name)
            .map(|(_, value)| value.as_os_str())
    }
}

/// A run that gave no exit status and no output to read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct NoAnswer;

/// `work` over `items` on at most `WORKERS` threads, the answers in the order of the items.
pub(crate) fn in_parallel<T: Sync, R: Send>(items: &[T], work: impl Fn(&T) -> R + Sync) -> Vec<R> {
    /// Each item runs a few `git` processes; a busy Mac keeps cores for the agents.
    const WORKERS: usize = 6;
    let next = AtomicUsize::new(0);
    let mut done: Vec<(usize, R)> = std::thread::scope(|scope| {
        let workers: Vec<_> = (0..WORKERS.min(items.len()))
            .map(|_| {
                scope.spawn(|| {
                    let mut mine = Vec::new();
                    loop {
                        let index = next.fetch_add(1, Ordering::Relaxed);
                        let Some(item) = items.get(index) else {
                            return mine;
                        };
                        mine.push((index, work(item)));
                    }
                })
            })
            .collect();
        workers
            .into_iter()
            .flat_map(|worker| match worker.join() {
                Ok(mine) => mine,
                Err(panic) => std::panic::resume_unwind(panic),
            })
            .collect()
    });
    done.sort_by_key(|(index, _)| *index);
    done.into_iter().map(|(_, answer)| answer).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_version_is_read_from_what_each_vendor_prints() {
        for (printed, major, minor, text) in [
            ("git version 2.54.0 (Apple Git-157)\n", 2, 54, "2.54.0"),
            ("git version 2.37.1.windows.1\n", 2, 37, "2.37.1.windows.1"),
            ("git version 2.38.GIT\n", 2, 38, "2.38.GIT"),
        ] {
            let version = GitVersion::parse(printed).expect(printed);
            assert_eq!(
                (version.major, version.minor, version.text.as_str()),
                (major, minor, text)
            );
        }
        assert_eq!(GitVersion::parse("not git"), None);
        assert!(
            !GitVersion::parse("git version 2.37.9")
                .expect("version")
                .is_at_least(2, 38)
        );
        assert!(
            GitVersion::parse("git version 3.0.0")
                .expect("version")
                .is_at_least(2, 38)
        );
    }

    #[test]
    fn parallel_answers_keep_the_order_of_their_items() {
        let items: Vec<usize> = (0..50).collect();
        assert_eq!(
            in_parallel(&items, |item| item * 2),
            items.iter().map(|item| item * 2).collect::<Vec<_>>()
        );
        assert!(in_parallel(&[], |item: &usize| *item).is_empty());
    }
}
