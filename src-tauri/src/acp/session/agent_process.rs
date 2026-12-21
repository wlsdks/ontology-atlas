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

/// Starts an agent where its End reaches every program it starts: on Unix as the leader of a
/// process group of its own, on Windows suspended and then in a job kept here under its key, so
/// even a grandchild whose agent has exited is found. The key is read before anything can wait
/// for the child.
pub(crate) fn start(
    command: &mut std::process::Command,
) -> Result<(std::process::Child, ProcessKey), String> {
    #[cfg(unix)]
    let mut child = {
        use std::os::unix::process::CommandExt;
        command
            .process_group(0)
            .spawn()
            .map_err(|err| format!("spawn-failed:{err}"))?
    };
    #[cfg(windows)]
    let (mut child, job) = crate::child_process::job::spawn_held(command)
        .map_err(|err| format!("spawn-failed:{err}"))?;
    #[cfg(not(any(unix, windows)))]
    let mut child = command
        .spawn()
        .map_err(|err| format!("spawn-failed:{err}"))?;
    match ProcessKey::of_child(&child) {
        Ok(key) => {
            #[cfg(windows)]
            agent_jobs::keep(key, job);
            Ok((child, key))
        }
        Err(err) => {
            let _ = child.kill();
            let _ = child.wait();
            Err(format!("spawn-failed:{err}"))
        }
    }
}

/// The job of each agent [`start`] spawned on Windows, until its End or until nothing in it runs.
#[cfg(windows)]
mod agent_jobs {
    use std::sync::{Mutex, MutexGuard, PoisonError};

    use crate::child_process::job::TreeJob;
    use crate::child_process::process_key::ProcessKey;

    static JOBS: Mutex<Vec<(ProcessKey, TreeJob)>> = Mutex::new(Vec::new());

    fn jobs() -> MutexGuard<'static, Vec<(ProcessKey, TreeJob)>> {
        JOBS.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Keeps `job` under `key`, and lets go of each job whose processes have all exited, so an
    /// agent that ended alone leaves no handle behind.
    pub(super) fn keep(key: ProcessKey, job: TreeJob) {
        let mut jobs = jobs();
        jobs.retain(|(_, kept)| !kept.is_empty());
        jobs.push((key, job));
    }

    pub(super) fn take(key: ProcessKey) -> Option<TreeJob> {
        let mut jobs = jobs();
        let at = jobs.iter().position(|(kept, _)| *kept == key)?;
        Some(jobs.swap_remove(at).1)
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
        agent_jobs::take(target).map_or(Ok(()), |job| {
            job.end()
                .map_err(|err| format!("failed to end the job of {}: {err}", target.pid()))
        })
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = target;
        Err("terminate_tree is unsupported on this platform".into())
    }
}

#[cfg(test)]
mod tests;
