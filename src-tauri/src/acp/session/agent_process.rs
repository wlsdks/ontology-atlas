#[cfg(unix)]
use machine_calls::process_key::ActError;
use machine_calls::process_key::ProcessKey;
use std::process::{Child, ExitStatus};
use std::time::Duration;

#[cfg(any(unix, windows))]
const GRACEFUL_EXIT_WAIT: Duration = Duration::from_millis(1_000);

/// How long [`end_tree`] leaves a tree to end by itself, from when its [`Force`] is no longer a person's to say. Twice the
/// wait of [`terminate_tree`], so where a Stop is what ended the program, its `KILL` comes first and
/// finds something to end: with only exited processes left macOS answers `EPERM`, which it reports as
/// a failed Stop.
#[cfg(unix)]
const OWNED_TREE_WAIT: Duration = GRACEFUL_EXIT_WAIT.saturating_mul(2);

/// How long a tree has to end by itself where a person may still say that it ends at once.
#[cfg(unix)]
const ASKED_EXIT_WAIT: Duration = Duration::from_secs(2);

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

/// When [`end_tree`] ends by force what a tree that was asked to end left running.
#[cfg(unix)]
#[derive(Clone, Copy, PartialEq, Eq)]
enum Force {
    AfterItsWait,
    /// A person can still say so: never before [`kill_tree`] or [`terminate_tree`] is called for it.
    OnceSaid,
}

/// The trees asked so far. A key is a few bytes, one per end in the app's life.
#[cfg(unix)]
fn asked_trees() -> std::sync::MutexGuard<'static, std::collections::HashMap<ProcessKey, Force>> {
    use std::collections::HashMap;
    use std::sync::{LazyLock, Mutex, PoisonError};
    static ASKED: LazyLock<Mutex<HashMap<ProcessKey, Force>>> = LazyLock::new(Mutex::default);
    ASKED.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Sends the tree `target` leads its `TERM`, unless it had one. A Stop and the thread that sees the
/// exit it causes both end the tree, and a second `TERM` ends a program that listens for one in the
/// middle of what it does on it, such as a save. Without a `force` the one said before stands.
#[cfg(unix)]
fn ask_to_end(target: ProcessKey, force: Option<Force>) -> Result<(), String> {
    // Held over the signal, so the thread that sees the exit it causes finds the key here.
    let mut asked = asked_trees();
    let said = asked.get(&target).copied();
    if said.is_none() {
        signal_group_or_leader(target, machine_calls::signal::Signal::TERM)?;
    }
    asked.insert(target, force.or(said).unwrap_or(Force::AfterItsWait));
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

/// What became of a tree that was asked to end.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Tree {
    Gone,
    StillRuns,
}

#[cfg(unix)]
fn wait_until_gone(deadline: std::time::Instant, target: ProcessKey) -> Result<Tree, String> {
    while std::time::Instant::now() < deadline {
        if !process_group_is_running(target)? {
            return Ok(Tree::Gone);
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    Ok(Tree::StillRuns)
}

#[cfg(unix)]
fn kill_at(deadline: std::time::Instant, target: ProcessKey) -> Result<(), String> {
    match wait_until_gone(deadline, target)? {
        Tree::Gone => Ok(()),
        Tree::StillRuns => signal_group_or_leader(target, machine_calls::signal::Signal::KILL),
    }
}

/// SIGTERM unless it had one, up to two seconds, and nothing more: what still runs is told, and nothing
/// of it is ended by force until [`kill_tree`] or [`terminate_tree`] is called for it. Windows has no
/// such request for a program without a window, so there it is [`terminate_tree`].
pub(crate) fn ask_tree(target: ProcessKey) -> Result<Tree, String> {
    #[cfg(unix)]
    {
        ask_to_end(target, Some(Force::OnceSaid))?;
        wait_until_gone(std::time::Instant::now() + ASKED_EXIT_WAIT, target)
    }
    #[cfg(not(unix))]
    {
        terminate_tree(target).map(|()| Tree::Gone)
    }
}

/// Ends a tree that [`ask_tree`] asked in vain.
pub(crate) fn kill_tree(target: ProcessKey) -> Result<(), String> {
    #[cfg(unix)]
    {
        asked_trees().insert(target, Force::AfterItsWait);
        kill_at(std::time::Instant::now(), target)
    }
    #[cfg(not(unix))]
    {
        terminate_tree(target)
    }
}

/// [`terminate_tree`] for each, all within the second one of them may take: the app waits for this
/// before it is gone. Windows waits for none that listens, so there one follows another.
pub(crate) fn terminate_trees(targets: &[ProcessKey]) {
    #[cfg(unix)]
    let ends = {
        let ask = |target: &ProcessKey| ask_to_end(*target, Some(Force::AfterItsWait));
        let asked: Vec<_> = targets.iter().map(ask).collect();
        let deadline = std::time::Instant::now() + GRACEFUL_EXIT_WAIT;
        let targets = targets.iter().zip(asked);
        targets.map(move |(target, asked)| asked.and_then(|()| kill_at(deadline, *target)))
    };
    #[cfg(not(unix))]
    let ends = targets.iter().map(|target| terminate_tree(*target));
    for error in ends.filter_map(Result::err) {
        log::warn!("an agent was left as the app closed: {error}");
    }
}

/// SIGTERM unless it had one, up to one second, then SIGKILL. On Windows the agent's job ends with
/// every process in it, and up to one second passes until they are gone.
pub(crate) fn terminate_tree(target: ProcessKey) -> Result<(), String> {
    #[cfg(unix)]
    {
        ask_to_end(target, Some(Force::AfterItsWait))?;
        kill_at(std::time::Instant::now() + GRACEFUL_EXIT_WAIT, target)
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
        let _ = ask_to_end(key, None);
        let is_a_persons = || asked_trees().get(&key) == Some(&Force::OnceSaid);
        machine_calls::signal::outwait_group(child, OWNED_TREE_WAIT, is_a_persons);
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

/// Waits for the process [`start`] gave to end, as [`try_wait_tree`] asks, and holds no thread
/// meanwhile. It is collected as soon as it exits: a Stop that finds only an exited process left in
/// the group reports a failure.
pub(crate) async fn wait_tree(mut child: Child, key: ProcessKey) -> std::io::Result<ExitStatus> {
    outwait(&mut child).await?;
    tauri::async_runtime::spawn_blocking(move || end_tree(&mut child, key))
        .await
        .map_err(std::io::Error::other)?
}

#[cfg(unix)]
async fn outwait(child: &mut Child) -> std::io::Result<()> {
    use tokio::signal::unix::{SignalKind, signal};
    // Listened for before the first look, so no exit falls between the two.
    let mut exits = signal(SignalKind::child())?;
    while !has_exited(child)? {
        exits.recv().await;
    }
    Ok(())
}

/// Windows tells no process that another one exited, and its job is ended however late this looks.
#[cfg(not(unix))]
async fn outwait(child: &mut Child) -> std::io::Result<()> {
    const LOOK_EVERY: Duration = Duration::from_millis(100);
    while !has_exited(child)? {
        tokio::time::sleep(LOOK_EVERY).await;
    }
    Ok(())
}

#[cfg(test)]
mod tests;
