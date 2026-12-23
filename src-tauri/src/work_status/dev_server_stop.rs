//! Stopping one dev server the page was offered in a port's row.

#![cfg_attr(
    not(target_os = "macos"),
    allow(
        dead_code,
        reason = "only macOS offers a stop, so the stop is unused elsewhere"
    )
)]

mod stop_log;
#[cfg(test)]
mod tests;

use std::collections::HashSet;
use std::path::{Path, PathBuf};
#[cfg(target_os = "macos")]
use std::sync::Mutex;
#[cfg(target_os = "macos")]
use std::time::{Duration, Instant};

use machine_calls::processes::{Processes, Unlisted};
use machine_calls::resources::Resources;
use serde::Serialize;

use super::load::holder::{Holder, holder_of};
use super::load::offers::HeldOffers;
use super::process_signal::{SignalSender, StopTarget, look, terminate_if_unchanged};
use stop_log::StopLog;

/// How long one look waits for the next.
#[cfg(target_os = "macos")]
const LOOK_GAP: Duration = Duration::from_millis(100);
/// Five seconds for the server to quit.
const LOOKS_FOR_ITS_END: usize = 50;
/// Then one second in which its session may start another.
const LOOKS_FOR_ANOTHER: usize = 10;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(
    tag = "status",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum ServerStop {
    /// The server ended and nothing of this account listens on a port it held.
    Stopped {
        /// What the process held just before the signal.
        memory_bytes: Option<u64>,
    },
    /// A port still listens: the server did not end in time, or a process outside its session
    /// keeps one, such as a child the server left behind.
    StillRunning,
    /// Another process under the same session listens on a port it held.
    Again,
    /// The server ended, and the system refused the listing that tells who holds its ports now.
    EndedUnchecked,
    /// The signal was sent, and the system refused every look at whether the server still runs.
    SentUnchecked,
    /// The offer is gone or its process is not the same any more, so nothing was sent.
    Changed,
}

/// Stops the server of offer `offer_id` and logs the signal in `log_folder` first. No process of
/// `acp_pids` is ever signalled. `None`: not now, and nothing was sent.
#[cfg(target_os = "macos")]
pub(super) fn stop(
    offers: &HeldOffers,
    root: &Path,
    offer_id: u64,
    acp_pids: &[u32],
    log_folder: &Path,
) -> Option<ServerStop> {
    static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());
    let _stopping = ONE_AT_A_TIME.try_lock().ok()?;
    let offered = offers.lock().find(root, offer_id, Instant::now());
    let Some(offered) = offered else {
        return Some(ServerStop::Changed);
    };
    let (computer, mut signals) = super::process_signal::this_computer();
    stop_offered(
        &computer,
        &mut signals,
        &offered,
        &super::agent_sessions::worktree_folders(root),
        acp_pids,
        &StopLog::in_folder(log_folder),
        || std::thread::sleep(LOOK_GAP),
    )
}

/// No server is offered on any system but macOS.
#[cfg(not(target_os = "macos"))]
pub(super) fn stop(
    _offers: &HeldOffers,
    _root: &Path,
    _offer_id: u64,
    _acp_pids: &[u32],
    _log_folder: &Path,
) -> Option<ServerStop> {
    None
}

/// The line goes to the log before the look that ends in the signal, so nothing but the look
/// stands between them. `None`: the line could not be written, so nothing was sent.
fn stop_offered(
    computer: &(impl Processes + Resources),
    sender: &mut impl SignalSender,
    offered: &StopTarget,
    worktrees: &[(PathBuf, String)],
    acp_pids: &[u32],
    log: &StopLog,
    wait: impl FnMut(),
) -> Option<ServerStop> {
    let memory_bytes = computer.usage(offered.pid).map(|usage| usage.memory_bytes);
    let line = log.begin(&offered.ports, offered.kind).ok()?;
    let answer = if terminate_if_unchanged(computer, sender, offered, worktrees, acp_pids) {
        after_the_signal(computer, offered, acp_pids, memory_bytes, wait)
    } else {
        ServerStop::Changed
    };
    // The signal is out and its line is written; a result that cannot be added changes neither.
    let _ = log.finish(line, answer);
    Some(answer)
}

fn after_the_signal(
    computer: &(impl Processes + Resources),
    offered: &StopTarget,
    acp_pids: &[u32],
    memory_bytes: Option<u64>,
    mut wait: impl FnMut(),
) -> ServerStop {
    let mut last_seen_running = None;
    for _ in 0..LOOKS_FOR_ITS_END {
        wait();
        if let Ok(listing) = look(computer) {
            let is_running = listing.has(offered.birth.key);
            last_seen_running = Some(is_running);
            if !is_running {
                break;
            }
        }
    }
    match last_seen_running {
        Some(false) => {}
        Some(true) => return ServerStop::StillRunning,
        None => return ServerStop::SentUnchecked,
    }
    let started_again = (0..LOOKS_FOR_ANOTHER).any(|_| {
        wait();
        session_listens(computer, offered, acp_pids)
    });
    if started_again {
        return ServerStop::Again;
    }
    match any_process_listens(computer, &offered.ports) {
        Ok(true) => ServerStop::StillRunning,
        Ok(false) => ServerStop::Stopped { memory_bytes },
        Err(_) => ServerStop::EndedUnchecked,
    }
}

/// Whether a process of the offer's session listens on a port the server held. O(processes × ancestor chain).
fn session_listens(
    computer: &(impl Processes + Resources),
    offered: &StopTarget,
    acp_pids: &[u32],
) -> bool {
    let Ok(listing) = look(computer) else {
        return false;
    };
    if !listing.has(offered.session_birth.key) {
        return false;
    }
    let by_pid = listing.by_pid();
    let session = HashSet::from([offered.session_pid]);
    listing.processes.iter().any(|process| {
        holder_of(process, &by_pid, acp_pids, &session) == Holder::Session(offered.session_pid)
            && computer
                .listening_ports(process.pid)
                .is_some_and(|ports| ports.iter().any(|port| offered.ports.contains(port)))
    })
}

fn any_process_listens(
    computer: &(impl Processes + Resources),
    held: &[u16],
) -> Result<bool, Unlisted> {
    let listing = look(computer)?;
    Ok(listing.processes.iter().any(|process| {
        computer
            .listening_ports(process.pid)
            .is_some_and(|ports| ports.iter().any(|port| held.contains(port)))
    }))
}
