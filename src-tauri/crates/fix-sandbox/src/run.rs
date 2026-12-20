//! One command line run to its end inside the sandbox, for a caller that waits for the answer:
//! Atlas's MCP tool `run_in_fix_worktree`. Everything the app's terminal commands pass first
//! passes here too, in the same order: the fix still stands, the line is not the person's to run,
//! and the working folder lies inside the fix.

use std::path::PathBuf;
use std::time::Duration;

use crate::refusal::{Refusal, refusal};
use crate::scope::{Scope, command_folder};

/// The shell that reads the line.
#[cfg(unix)]
const SHELL: &str = "/bin/bash";
/// How often a running command is checked against its stop, its fix and its time.
#[cfg(unix)]
const POLL: Duration = Duration::from_millis(100);
/// How long the output readers get once the command's group has ended.
#[cfg(unix)]
const READERS_GRACE: Duration = Duration::from_secs(2);

/// How much of each stream comes back, and how long a command may run.
#[derive(Debug, Clone, Copy)]
pub struct Limits {
    pub tail_bytes: usize,
    pub time: Duration,
}

/// Why a command did not run.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NotRun {
    /// The line is the person's to run.
    Refused(Refusal),
    /// The working folder is not inside the fix.
    CwdOutside,
    /// The fix's folders are gone.
    FixGone,
    /// Atlas no longer trusts the fix (`end::UNTRUSTED_LINE`).
    Untrusted(String),
    /// The sandbox could not start it.
    Failed(String),
}

/// What ended a command before it ended by itself.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stopped {
    /// The caller stopped waiting.
    Cancelled,
    /// The fix was discarded while it ran.
    FixGone,
    /// It ran past [`Limits::time`].
    TimeLimit,
}

/// How a command ended and the end of what it printed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ran {
    pub cwd: PathBuf,
    pub exit_code: Option<i32>,
    pub signal: Option<i32>,
    pub stopped: Option<Stopped>,
    pub stdout: String,
    pub stdout_truncated: bool,
    pub stderr: String,
    pub stderr_truncated: bool,
    pub duration: Duration,
}

/// Runs `line` with `/bin/bash -c` from `cwd` (the fix worktree when absent, read from there when
/// relative) inside the sandbox, until it ends, `stop` answers true, the fix is gone, or the time
/// limit passes; the whole process group ends with it and its temporary folder is removed.
pub fn run_line(
    scope: &Scope,
    line: &str,
    cwd: Option<&str>,
    limits: Limits,
    stop: &dyn Fn() -> bool,
) -> Result<Ran, NotRun> {
    if !scope.standing() {
        return Err(NotRun::FixGone);
    }
    if let Some(reason) = refusal(line, &[]) {
        return Err(NotRun::Refused(reason));
    }
    let folders = &scope.places.folders;
    let from_worktree = match (cwd, folders.first()) {
        (Some(cwd), Some(worktree)) => Some(worktree.join(cwd).to_string_lossy().into_owned()),
        _ => None,
    };
    let cwd = command_folder(folders, from_worktree.as_deref()).ok_or(NotRun::CwdOutside)?;
    run_in(scope, line, cwd, limits, stop)
}

#[cfg(not(unix))]
fn run_in(
    _scope: &Scope,
    _line: &str,
    _cwd: PathBuf,
    _limits: Limits,
    _stop: &dyn Fn() -> bool,
) -> Result<Ran, NotRun> {
    Err(NotRun::Failed(
        "the fix sandbox runs on macOS only".to_string(),
    ))
}

#[cfg(unix)]
fn run_in(
    scope: &Scope,
    line: &str,
    cwd: PathBuf,
    limits: Limits,
    stop: &dyn Fn() -> bool,
) -> Result<Ran, NotRun> {
    use std::os::unix::process::{CommandExt, ExitStatusExt};
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::Instant;

    static RUNS: AtomicU64 = AtomicU64::new(0);
    let name = format!(
        "run-{}-{}",
        std::process::id(),
        RUNS.fetch_add(1, Ordering::Relaxed)
    );
    let end = crate::end::CommandEnd::before(scope, line, &[]).map_err(NotRun::Untrusted)?;
    let temp =
        crate::sandbox::temp_folder(&scope.places.temp_parent, &name).map_err(NotRun::Failed)?;
    let args = ["-c".to_string(), line.to_string()];
    let program = crate::sandbox::Program {
        command: SHELL,
        args: &args,
        env: &[],
    };
    let mut command = crate::sandbox::sandboxed_command(program, &cwd, scope, &temp);
    let started = Instant::now();
    let mut child = match command.process_group(0).spawn() {
        Ok(child) => child,
        Err(err) => {
            let _ = crate::remove_tree(&temp);
            return Err(NotRun::Failed(err.to_string()));
        }
    };
    let group = child.id();
    let stdout = reader::read(child.stdout.take(), limits.tail_bytes);
    let stderr = reader::read(child.stderr.take(), limits.tail_bytes);
    let mut stopped = None;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) => {}
            Err(_) => break None,
        }
        stopped = if stop() {
            Some(Stopped::Cancelled)
        } else if !scope.standing() {
            Some(Stopped::FixGone)
        } else if started.elapsed() > limits.time {
            Some(Stopped::TimeLimit)
        } else {
            None
        };
        if stopped.is_some() {
            end_group(group);
            break child.wait().ok();
        }
        std::thread::sleep(POLL);
    };
    // The leader is gone; whatever it left running in its group goes too.
    end_group(group);
    let duration = started.elapsed();
    let deadline = Instant::now() + READERS_GRACE;
    let (stdout, stdout_truncated) = stdout.finish(deadline);
    let (mut stderr, stderr_truncated) = stderr.finish(deadline);
    let _ = crate::remove_tree(&temp);
    if let Some(note) = end.after() {
        stderr.push_str(&note);
    }
    Ok(Ran {
        cwd,
        exit_code: status.and_then(|status| status.code()),
        signal: status.and_then(|status| status.signal()),
        stopped,
        stdout,
        stdout_truncated,
        stderr,
        stderr_truncated,
        duration,
    })
}

#[cfg(unix)]
fn end_group(group: u32) {
    let Some(pid) = i32::try_from(group)
        .ok()
        .and_then(rustix::process::Pid::from_raw)
    else {
        return;
    };
    let _ = rustix::process::kill_process_group(pid, rustix::process::Signal::KILL);
}

#[cfg(unix)]
mod reader {
    use std::io::Read;
    use std::sync::{Arc, Mutex};
    use std::thread::JoinHandle;
    use std::time::Instant;

    use crate::tail::Tail;

    /// One stream read into a [`Tail`] on its own thread.
    pub(super) struct Reading {
        tail: Arc<Mutex<Tail>>,
        thread: Option<JoinHandle<()>>,
    }

    pub(super) fn read(stream: Option<impl Read + Send + 'static>, limit: usize) -> Reading {
        let tail = Arc::new(Mutex::new(Tail::new(limit)));
        let thread = stream.map(|mut stream| {
            let tail = tail.clone();
            std::thread::spawn(move || {
                let mut chunk = [0u8; 8192];
                while let Ok(read) = stream.read(&mut chunk) {
                    if read == 0 {
                        break;
                    }
                    if let (Ok(mut kept), Some(read)) = (tail.lock(), chunk.get(..read)) {
                        kept.push(read);
                    }
                }
            })
        });
        Reading { tail, thread }
    }

    impl Reading {
        /// The text read by `deadline`. A process that left the group may hold the pipe open; its
        /// reader is left behind rather than waited for.
        pub(super) fn finish(mut self, deadline: Instant) -> (String, bool) {
            if let Some(thread) = self.thread.take() {
                while !thread.is_finished() && Instant::now() < deadline {
                    std::thread::sleep(std::time::Duration::from_millis(10));
                }
                if thread.is_finished() {
                    let _ = thread.join();
                }
            }
            self.tail.lock().map(|tail| tail.text()).unwrap_or_default()
        }
    }
}
