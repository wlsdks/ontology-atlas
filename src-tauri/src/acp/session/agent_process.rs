#[cfg(unix)]
use crate::child_process::process_key::ActError;
use crate::child_process::process_key::ProcessKey;

/// Bounded so an adapter that never writes a newline cannot grow the buffer until the
/// app dies; an oversized line is dropped and reported, never truncated into bad JSON.
pub(crate) fn read_bounded_line<R: std::io::BufRead>(
    reader: &mut R,
    max_bytes: usize,
) -> std::io::Result<Option<Vec<u8>>> {
    let mut out: Vec<u8> = Vec::new();
    let mut oversized = false;
    loop {
        let available = match reader.fill_buf() {
            Ok(buf) => buf,
            Err(ref e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(e) => return Err(e),
        };
        if available.is_empty() {
            if oversized {
                return Err(line_too_long(max_bytes));
            }
            return Ok(if out.is_empty() { None } else { Some(out) });
        }
        let newline = available.iter().position(|b| *b == b'\n');
        let content = available
            .get(..newline.unwrap_or(available.len()))
            .unwrap_or(available);
        if !oversized && out.len() + content.len() > max_bytes {
            oversized = true;
            out = Vec::new();
        }
        if !oversized {
            out.extend_from_slice(content);
        }
        let consumed = content.len() + usize::from(newline.is_some());
        reader.consume(consumed);
        if newline.is_none() {
            continue;
        }
        if oversized {
            return Err(line_too_long(max_bytes));
        }
        // Lines ending in `\r\n` are accepted too.
        if out.last() == Some(&b'\r') {
            out.pop();
        }
        return Ok(Some(out));
    }
}

fn line_too_long(max_bytes: usize) -> std::io::Error {
    std::io::Error::new(
        std::io::ErrorKind::InvalidData,
        format!("acp line exceeded {max_bytes} bytes"),
    )
}

/// Generous because adapters may send a whole file in one line.
pub(crate) const MAX_LINE_BYTES: usize = 16 * 1024 * 1024;

#[cfg(unix)]
const GRACEFUL_EXIT_WAIT: std::time::Duration = std::time::Duration::from_millis(1_000);

/// How long what an exited program left running has to end by itself. Twice the wait of
/// [`terminate_tree`], so where that is what ended the program, its `KILL` comes first and finds
/// something to end: with only exited processes left macOS answers `EPERM`, which it reports as a
/// failed Stop.
#[cfg(unix)]
const LEFT_RUNNING_WAIT: std::time::Duration = GRACEFUL_EXIT_WAIT.saturating_mul(2);

/// The whole group is probed, so a TERM-ignoring grandchild is seen.
#[cfg(unix)]
fn process_group_is_running(pgid: u32) -> Result<bool, String> {
    let Err(err) = crate::child_process::signal::probe_group(pgid) else {
        return Ok(true);
    };
    match err.raw_os_error() {
        Some(libc::ESRCH) => Ok(false),
        // EPERM can appear while a TERMed group is reaped, so it counts as alive until the final signal.
        Some(libc::EPERM) => Ok(true),
        _ => Err(format!("failed to inspect process group {pgid}: {err}")),
    }
}

/// Group first: the adapter spawns CLIs, MCP servers and subagents that would outlive
/// the app. EPERM is not hidden as success, since the leader alone is not the tree. A leader
/// whose number another process now holds had its group end with it.
#[cfg(unix)]
fn signal_group_or_leader(
    target: ProcessKey,
    signal: crate::child_process::signal::Signal,
) -> Result<(), String> {
    let pid = target.pid();
    let group_err = match target.signal_group(signal) {
        Ok(()) | Err(ActError::Reused) => return Ok(()),
        Err(err) => err,
    };
    match group_err {
        ActError::Gone if !target.is_running() => Ok(()),
        ActError::Gone => match target.signal(signal) {
            Ok(()) | Err(ActError::Gone | ActError::Reused) => Ok(()),
            Err(_) if !target.is_running() => Ok(()),
            Err(leader_err) => Err(format!("failed to signal {pid}: {leader_err}")),
        },
        ActError::Refused(ref err) if err.raw_os_error() == Some(libc::EPERM) => {
            // Keep the error: nothing proves the grandchildren ended.
            if target.is_running() {
                let _ = target.signal(signal);
            }
            Err(format!("failed to signal process group {pid}: {group_err}"))
        }
        _ => Err(format!("failed to signal group {pid}: {group_err}")),
    }
}

/// Why [`start`] gave no process.
#[derive(Debug)]
pub(crate) enum StartFailure {
    Spawn(std::io::Error),
    /// The child started but its key could not be read; it was killed.
    Key(crate::child_process::process_key::KeyError),
}

impl std::fmt::Display for StartFailure {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Spawn(error) => error.fmt(f),
            Self::Key(error) => error.fmt(f),
        }
    }
}

/// Starts a program whose tree [`terminate_tree`] can end: an agent, an agent install, an adapter
/// fetch. On Unix it leads a process group of its own; on Windows it starts suspended and then
/// runs in a job kept here under its key, so even a grandchild whose parent has exited is found.
/// The key is read before anything can wait for the child.
pub(crate) fn start(
    command: &mut std::process::Command,
) -> Result<(std::process::Child, ProcessKey), StartFailure> {
    #[cfg(unix)]
    let mut child = {
        use std::os::unix::process::CommandExt;
        command
            .process_group(0)
            .spawn()
            .map_err(StartFailure::Spawn)?
    };
    #[cfg(windows)]
    let (mut child, job) =
        crate::child_process::job::spawn_held(command).map_err(StartFailure::Spawn)?;
    #[cfg(not(any(unix, windows)))]
    let mut child = command.spawn().map_err(StartFailure::Spawn)?;
    match ProcessKey::of_child(&child) {
        Ok(key) => {
            #[cfg(windows)]
            held_jobs::keep(key, job);
            Ok((child, key))
        }
        Err(err) => {
            let _ = child.kill();
            let _ = child.wait();
            Err(StartFailure::Key(err))
        }
    }
}

/// The job of each process [`start`] spawned on Windows. An entry outlives its job: once the job
/// has been ended, or nothing in it runs, only the key is kept, so ending it again is no error
/// while a key [`start`] never gave is one. A key is a few bytes, one per start in the app's life.
#[cfg(windows)]
mod held_jobs {
    use std::sync::{Mutex, MutexGuard, PoisonError};

    use crate::child_process::job::TreeJob;
    use crate::child_process::process_key::ProcessKey;

    enum Held {
        Running(TreeJob),
        Ended,
    }

    static JOBS: Mutex<Vec<(ProcessKey, Held)>> = Mutex::new(Vec::new());

    fn jobs() -> MutexGuard<'static, Vec<(ProcessKey, Held)>> {
        JOBS.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Keeps `job` under `key`, and lets go of each job whose processes have all exited, so a
    /// process that ended alone leaves no handle behind.
    pub(super) fn keep(key: ProcessKey, job: TreeJob) {
        let mut jobs = jobs();
        for (_, held) in jobs.iter_mut() {
            if matches!(held, Held::Running(job) if job.is_empty()) {
                *held = Held::Ended;
            }
        }
        jobs.push((key, Held::Running(job)));
    }

    /// Ends the job of `key`.
    pub(super) fn end(key: ProcessKey) -> Result<(), String> {
        let mut jobs = jobs();
        let Some((_, held)) = jobs.iter_mut().find(|(kept, _)| *kept == key) else {
            return Err(format!(
                "process {} was not started in a job, so its tree cannot be ended",
                key.pid()
            ));
        };
        match std::mem::replace(held, Held::Ended) {
            Held::Running(job) => job
                .end()
                .map_err(|err| format!("failed to end the job of {}: {err}", key.pid())),
            Held::Ended => Ok(()),
        }
    }
}

/// SIGTERM, up to one second, then SIGKILL. On Windows the agent's job ends at once with every
/// process in it.
pub(crate) fn terminate_tree(target: ProcessKey) -> Result<(), String> {
    #[cfg(unix)]
    {
        signal_group_or_leader(target, crate::child_process::signal::Signal::TERM)?;
        let deadline = std::time::Instant::now() + GRACEFUL_EXIT_WAIT;
        while std::time::Instant::now() < deadline {
            if !process_group_is_running(target.pid())? {
                return Ok(());
            }
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        signal_group_or_leader(target, crate::child_process::signal::Signal::KILL)
    }
    #[cfg(windows)]
    {
        held_jobs::end(target)
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = target;
        Err("terminate_tree is unsupported on this platform".into())
    }
}

/// Waits until the process [`start`] gave has exited, a crash or a kill from outside included, ends
/// every program it left running, and answers its exit code. On Unix it is collected last: until
/// then its number, which is its group's, passes to no other process, so the signals reach only what
/// it started. On Windows its job is ended, which names no process by number.
pub(crate) fn wait_then_end_tree(mut child: std::process::Child, key: ProcessKey) -> Option<i32> {
    #[cfg(unix)]
    match crate::child_process::signal::wait_uncollected(&child) {
        Ok(()) => crate::child_process::signal::end_group(&mut child, LEFT_RUNNING_WAIT),
        Err(err) => log::warn!(
            "what process {} left running was not ended: {err}",
            key.pid()
        ),
    }
    let code = child.wait().ok().and_then(|status| status.code());
    #[cfg(not(unix))]
    if let Err(err) = terminate_tree(key) {
        log::warn!(
            "what process {} left running was not ended: {err}",
            key.pid()
        );
    }
    code
}

#[cfg(test)]
mod tests;
