#[cfg(unix)]
use machine_calls::process_key::ActError;
use machine_calls::process_key::ProcessKey;
use std::process::{Child, ExitStatus};
use std::time::Duration;

#[cfg(any(unix, windows))]
const GRACEFUL_EXIT_WAIT: Duration = Duration::from_millis(1_000);

/// How long [`end_tree`] leaves a tree to end by itself. Twice the wait of [`terminate_tree`], so
/// where a Stop is what ended the program, its `KILL` comes first and finds something to end: with
/// only exited processes left macOS answers `EPERM`, which it reports as a failed Stop.
#[cfg(unix)]
const OWNED_TREE_WAIT: Duration = GRACEFUL_EXIT_WAIT.saturating_mul(2);

/// The whole group is probed, so a TERM-ignoring grandchild is seen.
#[cfg(unix)]
fn process_group_is_running(leader: ProcessKey) -> Result<bool, String> {
    let Err(err) = leader.probe_group() else {
        return Ok(true);
    };
    match err.raw_os_error() {
        Some(libc::ESRCH) => Ok(false),
        // EPERM can appear while a TERMed group is reaped, so it counts as alive until the final signal.
        Some(libc::EPERM) => Ok(true),
        _ => Err(format!(
            "failed to inspect process group {}: {err}",
            leader.pid()
        )),
    }
}

/// Group first: the adapter spawns CLIs, MCP servers and subagents that would outlive
/// the app. EPERM is not hidden as success, since the leader alone is not the tree. A leader
/// whose number another process now holds had its group end with it.
#[cfg(unix)]
fn signal_group_or_leader(
    target: ProcessKey,
    signal: machine_calls::signal::Signal,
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

/// Sends the tree `target` leads its `TERM`, unless it had one. A Stop and the thread that sees the
/// exit it causes both end the tree, and a second `TERM` ends a program that listens for one in the
/// middle of what it does on it, such as a save.
#[cfg(unix)]
fn ask_to_end(target: ProcessKey) -> Result<(), String> {
    use std::sync::{Mutex, PoisonError};
    /// The trees asked so far. A key is a few bytes, one per end in the app's life.
    static ASKED: Mutex<Vec<ProcessKey>> = Mutex::new(Vec::new());
    // Held over the signal, so the thread that sees the exit it causes finds the key here.
    let mut asked = ASKED.lock().unwrap_or_else(PoisonError::into_inner);
    if !asked.contains(&target) {
        signal_group_or_leader(target, machine_calls::signal::Signal::TERM)?;
        asked.push(target);
    }
    Ok(())
}

/// Why [`start`] gave no process.
#[derive(Debug)]
pub(crate) enum StartFailure {
    Spawn(std::io::Error),
    /// The child started but its key could not be read; it was killed.
    Key(machine_calls::process_key::KeyError),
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
) -> Result<(Child, ProcessKey), StartFailure> {
    #[cfg(unix)]
    let mut child = {
        use std::os::unix::process::CommandExt;
        command
            .process_group(0)
            .spawn()
            .map_err(StartFailure::Spawn)?
    };
    #[cfg(windows)]
    let (mut child, job) = machine_calls::job::spawn_held(command).map_err(StartFailure::Spawn)?;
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

    use machine_calls::job::TreeJob;
    use machine_calls::process_key::ProcessKey;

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

    /// Ends the job of `key`. Other jobs start and end while this one's processes go.
    pub(super) fn end(key: ProcessKey) -> Result<(), String> {
        let held = jobs()
            .iter_mut()
            .find(|(kept, _)| *kept == key)
            .map(|(_, held)| std::mem::replace(held, Held::Ended))
            .ok_or_else(|| {
                format!(
                    "process {} was not started in a job, so its tree cannot be ended",
                    key.pid()
                )
            })?;
        match held {
            Held::Running(job) => job
                .end_within(super::GRACEFUL_EXIT_WAIT)
                .map_err(|err| format!("failed to end the job of {}: {err}", key.pid())),
            Held::Ended => Ok(()),
        }
    }
}

/// SIGTERM unless it had one, up to one second, then SIGKILL. On Windows the agent's job ends with
/// every process in it, and up to one second passes until they are gone.
pub(crate) fn terminate_tree(target: ProcessKey) -> Result<(), String> {
    #[cfg(unix)]
    {
        ask_to_end(target)?;
        let deadline = std::time::Instant::now() + GRACEFUL_EXIT_WAIT;
        while std::time::Instant::now() < deadline {
            if !process_group_is_running(target)? {
                return Ok(());
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        signal_group_or_leader(target, machine_calls::signal::Signal::KILL)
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

/// Ends the process [`start`] gave with everything it started, whether it still runs or has exited,
/// and collects it: for the thread that owns `child`, where [`terminate_tree`] is for every other. On
/// Unix its number, which is its group's, passes to no other process while it is uncollected or a
/// member is left, so the signals reach only what it started. On Windows its job is ended, which
/// names no process by number.
pub(crate) fn end_tree(child: &mut Child, key: ProcessKey) -> std::io::Result<ExitStatus> {
    debug_assert_eq!(child.id(), key.pid(), "another process's key");
    #[cfg(unix)]
    {
        // An error leaves nothing to ask: the exited process alone answers `EPERM` on macOS.
        let _ = ask_to_end(key);
        machine_calls::signal::outwait_group(child, OWNED_TREE_WAIT);
    }
    #[cfg(not(unix))]
    if let Err(err) = terminate_tree(key) {
        log::warn!("the tree of process {} was not ended: {err}", key.pid());
    }
    child.wait()
}

/// Whether the process [`start`] gave has exited; it stays uncollected.
fn has_exited(child: &mut Child) -> std::io::Result<bool> {
    #[cfg(unix)]
    return Ok(machine_calls::signal::exit_uncollected(child)?.is_some());
    #[cfg(not(unix))]
    return Ok(child.try_wait()?.is_some());
}

/// How the process [`start`] gave ended, or `None` while it runs. One that has exited, a crash or a
/// kill from outside included, took what it left running with it ([`end_tree`]).
pub(crate) fn try_wait_tree(
    child: &mut Child,
    key: ProcessKey,
) -> std::io::Result<Option<ExitStatus>> {
    has_exited(child)?.then(|| end_tree(child, key)).transpose()
}

/// How often a running process is asked whether it has exited. A program whose output has ended is
/// asked at once and then more often, so only one that something it started still writes for waits.
const EXIT_LOOK: Duration = Duration::from_millis(500);
const FIRST_EXIT_LOOK: Duration = Duration::from_millis(10);

/// Waits for the process [`start`] gave to end, as [`try_wait_tree`] asks, and holds no thread
/// meanwhile. `output_ended` is only a hint of when to look.
pub(crate) async fn wait_tree(
    mut child: Child,
    key: ProcessKey,
    output_ended: impl Future<Output = ()>,
) -> std::io::Result<ExitStatus> {
    let mut output_ended = std::pin::pin!(output_ended);
    let mut pause = EXIT_LOOK;
    let mut is_writing = true;
    while !has_exited(&mut child)? {
        if !is_writing {
            tokio::time::sleep(pause).await;
            pause = EXIT_LOOK.min(pause.saturating_mul(2));
        } else if tokio::time::timeout(pause, &mut output_ended).await.is_ok() {
            is_writing = false;
            pause = FIRST_EXIT_LOOK;
        }
    }
    tauri::async_runtime::spawn_blocking(move || end_tree(&mut child, key))
        .await
        .map_err(std::io::Error::other)?
}

#[cfg(test)]
mod tests;
