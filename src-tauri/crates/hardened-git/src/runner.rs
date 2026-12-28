//! Running a hardened `git` and collecting what it printed.

use std::ffi::OsString;
use std::io::{Read, Write};
use std::path::Path;
use std::process::{Child, Command, Output, Stdio};
use std::sync::{Arc, Mutex, PoisonError, mpsc};
use std::time::{Duration, Instant};

use crate::HardeningError;
use crate::argv::{hardened_git_argv, starts_hooks};
use crate::environment::{git_env, show_nesting, with_optional_locks, without_optional_locks};
use crate::index_copy::IndexCopy;
use crate::kept_index::{KeptIndexes, Verdict};
use crate::last_moment::{at_most, last_moment};
use crate::program::git_program;
use crate::purpose::{Index, Purpose};
use crate::repository::READ_TIMEOUT;
use crate::stopped_by_filter::checked_output;
use crate::without_a_start::{Known, known};

/// How long a stop or a deadline may go unseen. The end of a run is not waited for by this clock: its
/// output closes then, which wakes the wait at once.
const POLL_INTERVAL: Duration = Duration::from_millis(20);

/// The waits between two looks at a `git` that closed its output and is about to end: the first is
/// far under what a run takes, and one that goes on after all is soon looked at no more often than
/// any other.
#[derive(Debug)]
pub(crate) struct Ending(Duration);

impl Ending {
    pub(crate) const fn new() -> Self {
        Self(Duration::from_micros(50))
    }

    pub(crate) fn wait(&mut self) {
        std::thread::sleep(self.0);
        self.0 = (self.0 * 2).min(POLL_INTERVAL);
    }
}

/// How long the output streams may stay open once `git` has exited. Only a process it left
/// running holds them then (a hook's background job, an ssh connection kept for reuse), and what
/// that writes is not git's answer: waiting for it would last as long as that process does.
const STREAM_CLOSE_GRACE: Duration = Duration::from_secs(2);

/// A call with `git` as soon as it is spawned ([`GitInvocation::on_spawn`]). On Windows `git`
/// starts suspended, so the hook sees it before its first instruction and must let it run
/// (`ResumeThread` on `ChildExt::main_thread_handle`): the app places it in a job first, which ends
/// every program `git` starts. Elsewhere `git` is already running. An error kills `git` and ends
/// the run with [`GitRunError::Spawn`].
#[derive(Clone, Copy)]
pub struct ResumeSuspended<'a>(pub &'a dyn Fn(&Child) -> std::io::Result<()>);

/// What to run, and what to bound.
pub struct GitInvocation<'a> {
    /// The folder `git -C` names.
    pub cwd: &'a Path,
    /// The subcommand and its arguments, without a leading `-C`.
    pub args: &'a [String],
    pub purpose: Purpose,
    /// A run that must reach a remote: it keeps transports, and the verbs `fetch`, `pull`, `push`,
    /// `clone` and `ls-remote` get the `ext::` guard whether or not this is set. Without it a
    /// network verb runs with every transport refused, so it fails instead of fetching.
    pub network: bool,
    /// Per stream: output past this many bytes ends the run with
    /// [`GitRunError::OutputTooLarge`].
    pub max_output: usize,
    /// A run past this is killed and ends with [`GitRunError::TimedOut`]. `Duration::MAX` is for a
    /// run a person watches and ends through [`Self::stop`]: no clock ends it.
    pub timeout: Duration,
    /// Asked before `git` starts and while it runs: once it says yes, the run is killed and ends
    /// with [`GitRunError::Stopped`].
    pub stop: Option<&'a dyn Fn() -> bool>,
    /// Bytes written to standard input; `None` closes it.
    pub stdin: Option<&'a [u8]>,
    /// A file `git` has open as its standard input in place of [`Self::stdin`], for a lock on it that
    /// lasts as long as `git`.
    pub held: Option<std::fs::File>,
    /// A file `git` takes for the repository's index, as `git` spells it from [`Self::cwd`]. An
    /// inherited `GIT_INDEX_FILE` never reaches a run.
    pub index_file: Option<&'a Path>,
    /// For a question asked often: the indexes kept for those. The answer is the same.
    pub kept: Option<&'a KeptIndexes>,
    /// On Unix, `git` starts as the leader of a process group of its own, and a run ended by its
    /// timeout or its stop is ended by calling this, so every hook, `ssh` or helper it started ends
    /// with it. The call ends the group whole and returns; it should let `git` remove its locks
    /// first (`TERM` before `KILL`). `None` keeps `git` in the caller's group and kills `git` alone.
    pub end_group: Option<&'a dyn Fn(&mut Child)>,
    /// Called with `git` as soon as it is spawned ([`ResumeSuspended`]).
    pub on_spawn: Option<ResumeSuspended<'a>>,
    /// The environment to start from. `None` is this process's own; callers that must not
    /// depend on it (tests, a spawned child's chosen environment) pass theirs.
    pub environment: Option<Vec<(OsString, OsString)>>,
}

impl<'a> GitInvocation<'a> {
    /// A question with the usual 4 MiB bound per stream, the timeout of a read and no standard
    /// input.
    pub fn new(cwd: &'a Path, args: &'a [String]) -> Self {
        Self {
            cwd,
            args,
            purpose: Purpose::Ask,
            network: false,
            max_output: 4 * 1024 * 1024,
            timeout: READ_TIMEOUT,
            stop: None,
            stdin: None,
            held: None,
            index_file: None,
            kept: None,
            end_group: None,
            on_spawn: None,
            environment: None,
        }
    }
}

/// What a finished `git` printed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GitOutput {
    /// Exit code; `None` when a signal ended the process.
    pub code: Option<i32>,
    pub stdout: Vec<u8>,
    pub stderr: Vec<u8>,
}

impl GitOutput {
    pub fn success(&self) -> bool {
        self.code == Some(0)
    }

    pub fn stdout_text(&self) -> String {
        String::from_utf8_lossy(&self.stdout).into_owned()
    }

    pub fn stderr_text(&self) -> String {
        String::from_utf8_lossy(&self.stderr).into_owned()
    }
}

/// Why a hardened `git` produced no [`GitOutput`].
#[derive(Debug, thiserror::Error)]
pub enum GitRunError {
    #[error(transparent)]
    Hardening(#[from] HardeningError),
    /// `git` could not be started (not installed, or not on the search path).
    #[error("git could not start: {0}")]
    Spawn(std::io::Error),
    #[error("git printed more than the allowed output")]
    OutputTooLarge,
    #[error("git did not finish in time")]
    TimedOut,
    /// The caller no longer wants the answer ([`GitInvocation::stop`]).
    #[error("git was stopped")]
    Stopped,
}

/// `CREATE_NO_WINDOW`: a Windows child must not open a console window.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// `CREATE_SUSPENDED`: the child's first thread waits until it is resumed.
#[cfg(windows)]
const CREATE_SUSPENDED: u32 = 0x0000_0004;

pub(crate) fn hide_console(command: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    {
        let _ = command;
    }
}

/// What one output stream gave so far, and whether it passed its limit.
type Collected = Arc<Mutex<(Vec<u8>, bool)>>;

/// Told what a run prints on either stream, as it comes and in place of an answer that holds it.
pub type Heard = Arc<dyn Fn(&[u8]) + Send + Sync>;

/// Where the output of a run goes.
#[derive(Clone)]
pub(crate) enum Printed {
    /// Into the answer, at most this many bytes of a stream.
    UpTo(usize),
    To(Heard),
}

/// Reads to the end of `stream`, so the child never blocks on a full pipe.
fn read_whole(mut stream: impl Read, printed: &Printed, collected: &Collected) {
    match printed {
        Printed::UpTo(limit) => read_bounded(stream, *limit, collected),
        Printed::To(heard) => {
            let mut chunk = [0u8; 16 * 1024];
            while let Ok(count @ 1..) = stream.read(&mut chunk) {
                heard(chunk.get(..count).unwrap_or(&[]));
            }
        }
    }
}

/// Reads to the end of `stream` into `collected`, keeping at most `limit` bytes. Past the limit
/// the rest is read and dropped, and the flag says it happened.
fn read_bounded(mut stream: impl Read, limit: usize, collected: &Collected) {
    let mut chunk = [0u8; 16 * 1024];
    loop {
        match stream.read(&mut chunk) {
            Ok(0) | Err(_) => return,
            Ok(count) => {
                let take = chunk.get(..count).unwrap_or(&[]);
                let mut guard = collected.lock().unwrap_or_else(PoisonError::into_inner);
                let (bytes, over) = &mut *guard;
                if *over || bytes.len() + take.len() > limit {
                    *over = true;
                    *bytes = Vec::new();
                } else {
                    bytes.extend_from_slice(take);
                }
            }
        }
    }
}

/// One output stream read on a thread of its own.
struct StreamReader {
    collected: Collected,
    ended: mpsc::Receiver<std::convert::Infallible>,
}

impl StreamReader {
    fn start(stream: impl Read + Send + 'static, printed: Printed) -> Self {
        let collected = Collected::default();
        let (sender, ended) = mpsc::channel();
        let target = Arc::clone(&collected);
        std::thread::spawn(move || {
            read_whole(stream, &printed, &target);
            drop(sender);
        });
        Self { collected, ended }
    }

    /// Whether the stream ended, waiting for it no longer than `longest`.
    fn ends_within(&self, longest: Duration) -> bool {
        // Its reader sends nothing: the stream ended when it is gone.
        self.ended.recv_timeout(longest) == Err(mpsc::RecvTimeoutError::Disconnected)
    }

    /// What the stream gave, once it ended or `until` passed: a process `git` left running may
    /// hold it open, and its reader then ends when that process does.
    fn finish(self, until: Instant) -> (Vec<u8>, bool) {
        self.ends_within(until.saturating_duration_since(Instant::now()));
        std::mem::take(
            &mut *self
                .collected
                .lock()
                .unwrap_or_else(PoisonError::into_inner),
        )
    }
}

/// Starts `command` where the run can reach what it starts: on Unix in a process group of its own
/// when the run can end that group, on Windows suspended when a spawn hook will place it.
fn prepare_tree(
    command: &mut Command,
    end_group: Option<&dyn Fn(&mut Child)>,
    on_spawn: Option<ResumeSuspended<'_>>,
) {
    #[cfg(unix)]
    if end_group.is_some() {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    #[cfg(windows)]
    if on_spawn.is_some() {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW | CREATE_SUSPENDED);
    }
    #[cfg(unix)]
    let _ = on_spawn;
    #[cfg(windows)]
    let _ = end_group;
    #[cfg(not(any(unix, windows)))]
    let _ = (command, end_group, on_spawn);
}

/// The one way to start a hardened `git`: the argument list of [`hardened_git_argv`] and the
/// environment of [`git_env`], with nothing inherited past them and no console window. `args` is
/// the subcommand and its arguments; `environment` is the one to start from (`None` is this
/// process's). Of its runs only a person's `commit`, and a merge marked as theirs
/// ([`as_persons_merge`](crate::as_persons_merge)), run their hooks, and only those and a `network`
/// run keep transports; [`add_persons_worktree`](crate::add_persons_worktree) does not come through
/// here. The caller adds standard streams, a process group or a deadline; an extra environment
/// setting it adds can only narrow what `git` does (`LC_ALL`, `GIT_NO_REPLACE_OBJECTS`).
///
/// A `diff` started from here lists a file that was only touched: what leaves it out is a copy of the
/// index, which [`run_git`] makes and takes away after the run.
pub fn hardened_command<S: AsRef<str>>(
    cwd: &Path,
    args: &[S],
    purpose: Purpose,
    network: bool,
    environment: Option<Vec<(OsString, OsString)>>,
) -> Result<Command, HardeningError> {
    let index = Index::OfTheRepository;
    purpose.check(args, index)?;
    command_of(cwd, args, purpose, index, network, environment)
}

/// Whether [`hardened_command`] would refuse `args` over the repository's own files and settings,
/// whoever's turn it is. It starts none of it.
pub fn check_run<S: AsRef<str>>(
    cwd: &Path,
    args: &[S],
    environment: Option<Vec<(OsString, OsString)>>,
) -> Result<(), HardeningError> {
    let index = Index::OfTheRepository;
    command_of(cwd, args, Purpose::Ask, index, false, environment).map(drop)
}

fn command_of<S: AsRef<str>>(
    cwd: &Path,
    args: &[S],
    purpose: Purpose,
    index: Index,
    network: bool,
    environment: Option<Vec<(OsString, OsString)>>,
) -> Result<Command, HardeningError> {
    let base = environment.unwrap_or_else(|| std::env::vars_os().collect());
    let (command_line, shows_nesting) = hardened_git_argv(cwd, args, index, network, &base)?;
    let runs_hooks = starts_hooks(args);
    let mut environment = git_env(base, network || runs_hooks);
    if let Index::Kept(_) = index {
        with_optional_locks(&mut environment);
    } else if purpose == Purpose::Ask {
        without_optional_locks(&mut environment);
    }
    if shows_nesting {
        show_nesting(&mut environment);
    }
    let mut command = Command::new(git_program(&environment, runs_hooks));
    hide_console(&mut command);
    command.args(&command_line).env_clear().envs(environment);
    Ok(command)
}

/// Runs [`hardened_command`] with bounded output on both streams, an optional timeout, and no
/// terminal input, unless the repository's own files say what it would print ([`known`]).
pub fn run_git(mut invocation: GitInvocation<'_>) -> Result<GitOutput, GitRunError> {
    // Before all that a run has to ask first: the caller waits for that too.
    let deadline = Instant::now().checked_add(at_most(invocation.timeout));
    if last_moment().is_some_and(|moment| Instant::now() >= moment) {
        return Err(GitRunError::TimedOut);
    }
    if invocation.stop.is_some_and(|stop| stop()) {
        return Err(GitRunError::Stopped);
    }
    let index = match invocation.index_file {
        Some(_) => Index::OfTheRun,
        None => Index::OfTheRepository,
    };
    invocation.purpose.check(invocation.args, index)?;
    let environment = invocation
        .environment
        .take()
        .unwrap_or_else(|| std::env::vars_os().collect());
    let args = invocation.args;
    let asking = match known(invocation.cwd, args, &environment) {
        Known::Answer(answer) => return Ok(answer),
        Known::Ask(asking) => asking,
    };
    let output = start_git(&invocation, environment, deadline)?;
    if let Some(asking) = asking {
        asking.keep(args, &output);
    }
    Ok(output)
}

/// The run itself, ended at `deadline`; no clock ends one that has none.
fn start_git(
    invocation: &GitInvocation<'_>,
    environment: Vec<(OsString, OsString)>,
    deadline: Option<Instant>,
) -> Result<GitOutput, GitRunError> {
    let (cwd, args) = (invocation.cwd, invocation.args);
    if let Some(index_file) = invocation.index_file {
        let own = Some((Index::OfTheRun, index_file));
        return run_on(own, invocation, environment, deadline);
    }
    if let Some(output) = ask_kept(invocation, &environment, deadline)? {
        return Ok(output);
    }
    // Held to the end of the run, and then taken away.
    let copy = IndexCopy::for_run(cwd, args, &environment);
    let copied = copy.as_ref().map(IndexCopy::for_git);
    let index = copied.as_deref().map(|file| (Index::OfTheRun, file));
    run_on(index, invocation, environment, deadline)
}

/// `None` where the repository's own index is to be asked.
fn ask_kept(
    invocation: &GitInvocation<'_>,
    environment: &[(OsString, OsString)],
    deadline: Option<Instant>,
) -> Result<Option<GitOutput>, GitRunError> {
    let is_question = invocation.purpose == Purpose::Ask && !invocation.network;
    let Some(kept) = invocation.kept.filter(|_| is_question) else {
        return Ok(None);
    };
    for _ in 0..2 {
        let Some(run) = kept.for_run(invocation.cwd, invocation.args, environment) else {
            break;
        };
        let index = (Index::Kept(run.question()), &*run.index_for_git());
        let output = run_on(Some(index), invocation, environment.to_vec(), deadline)?;
        match run.end(&output) {
            Verdict::Answered => return Ok(Some(output)),
            Verdict::AskAgain => {}
            Verdict::AskTheRepository => break,
        }
    }
    Ok(None)
}

/// `index` is the file `git` takes in place of the repository's own, and what it is.
fn run_on(
    index: Option<(Index, &Path)>,
    invocation: &GitInvocation<'_>,
    environment: Vec<(OsString, OsString)>,
    deadline: Option<Instant>,
) -> Result<GitOutput, GitRunError> {
    let (whose, file) = index.map_or((Index::OfTheRepository, None), |(whose, file)| {
        (whose, Some(file))
    });
    let mut command = command_of(
        invocation.cwd,
        invocation.args,
        invocation.purpose,
        whose,
        invocation.network,
        Some(environment),
    )?;
    if let Some(file) = file {
        command.env("GIT_INDEX_FILE", file);
    }
    let printed = Printed::UpTo(invocation.max_output);
    watch_over(command, invocation, &printed, deadline)
}

/// Starts `command` and sees it to its end within the bounds of `invocation`.
pub(crate) fn watch_over(
    mut command: Command,
    invocation: &GitInvocation<'_>,
    printed: &Printed,
    deadline: Option<Instant>,
) -> Result<GitOutput, GitRunError> {
    let stopped = || invocation.stop.is_some_and(|stop| stop());
    let input = match &invocation.held {
        Some(file) => file.try_clone().map_err(GitRunError::Spawn)?.into(),
        None if invocation.stdin.is_some() => Stdio::piped(),
        None => Stdio::null(),
    };
    command
        .stdin(input)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    prepare_tree(&mut command, invocation.end_group, invocation.on_spawn);
    let mut child = command.spawn().map_err(GitRunError::Spawn)?;
    if let Some(Err(error)) = invocation
        .on_spawn
        .map(|ResumeSuspended(hook)| hook(&child))
    {
        let _ = child.kill();
        let _ = child.wait();
        return Err(GitRunError::Spawn(error));
    }

    let input = invocation.stdin.map(<[u8]>::to_vec);
    // Not waited for: a `git` that exits before reading everything closes the pipe, and that is
    // its answer; a process it left holding the pipe must not hold the run.
    if let Some((mut pipe, bytes)) = child.stdin.take().zip(input) {
        std::thread::spawn(move || {
            let _ = pipe.write_all(&bytes);
        });
    }
    let stdout_reader = child
        .stdout
        .take()
        .map(|pipe| StreamReader::start(pipe, printed.clone()));
    let stderr_reader = child
        .stderr
        .take()
        .map(|pipe| StreamReader::start(pipe, printed.clone()));

    let mut ending = Ending::new();
    let mut has_printed_all = stdout_reader.is_none();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {}
            Err(error) => return Err(GitRunError::Spawn(error)),
        }
        let ended = if stopped() {
            Some(GitRunError::Stopped)
        } else {
            deadline
                .is_some_and(|moment| Instant::now() >= moment)
                .then_some(GitRunError::TimedOut)
        };
        if let Some(ended) = ended {
            // Off Unix git has no group of its own: what holds its tree there is the spawn hook's.
            if let Some(end_group) = invocation.end_group.filter(|_| cfg!(unix)) {
                end_group(&mut child);
            }
            let _ = child.kill();
            let _ = child.wait();
            return Err(ended);
        }
        // The output closes as `git` ends, so waiting for that loses no time to a clock.
        match &stdout_reader {
            Some(reader) if !has_printed_all => {
                has_printed_all = reader.ends_within(POLL_INTERVAL);
            }
            _ => ending.wait(),
        }
    };
    let until = Instant::now() + STREAM_CLOSE_GRACE;
    let (stdout, stdout_over) = stdout_reader.map_or_default(|reader| reader.finish(until));
    let (stderr, stderr_over) = stderr_reader.map_or_default(|reader| reader.finish(until));
    if stdout_over || stderr_over {
        return Err(GitRunError::OutputTooLarge);
    }
    let output = Output {
        status,
        stdout,
        stderr,
    };
    let output = checked_output(&command, output)?;
    Ok(GitOutput {
        code: output.status.code(),
        stdout: output.stdout,
        stderr: output.stderr,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A spawn hook that cannot hold `git` ends the run before `git` answers: on Windows `git` is
    /// still suspended then, so it never runs.
    #[test]
    fn a_spawn_hook_that_refuses_ends_the_run_with_the_spawn_error() {
        let cwd = std::env::temp_dir();
        let args = ["--version".to_string()];
        let seen = std::cell::Cell::new(None);
        let refuse = |git: &Child| {
            seen.set(Some(git.id()));
            Err(std::io::Error::other("no job"))
        };
        let mut invocation = GitInvocation::new(&cwd, &args);
        invocation.on_spawn = Some(ResumeSuspended(&refuse));

        let ended = run_git(invocation);

        assert!(
            matches!(&ended, Err(GitRunError::Spawn(error)) if error.to_string() == "no job"),
            "{ended:?}"
        );
        assert!(seen.get().is_some(), "the hook was never called");
    }
}
