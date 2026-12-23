//! The one gate a signal to a process Atlas did not start passes: its identity is read again right
//! before one `SIGTERM`, never to a group. What became of it is looked at through here too, so an act
//! on a process lists the processes in one place.

#![cfg_attr(
    not(target_os = "macos"),
    allow(
        dead_code,
        reason = "only macOS offers a stop, so the gate is unused elsewhere"
    )
)]

#[cfg(test)]
mod tests;

use std::collections::{BTreeSet, HashMap};
use std::path::PathBuf;

use super::load::attribute::{ToolGroup, deepest_worktree, group_for, is_gradle_daemon_folder};
use machine_calls::process_key::ProcessKey;
#[cfg(target_os = "macos")]
use machine_calls::processes::KernelProcesses;
use machine_calls::processes::{Processes, Unlisted};
use machine_calls::resources::Resources;
#[cfg(target_os = "macos")]
use machine_calls::signal::Signal;
use machine_facts::{Birth, Listing, ProcessFacts, listed_processes, self_and_ancestors};

/// launchd, which no signal of Atlas may name.
const LAUNCHD_PID: u32 = 1;

/// The kernel names of the shells an agent runs a command in.
const SHELLS: [&str; 8] = ["zsh", "bash", "sh", "fish", "dash", "ksh", "tcsh", "csh"];

/// One dev server that may be stopped, with every fact its offer was made from. A signal is sent
/// only while a fresh read gives an equal value.
#[derive(Clone, PartialEq, Eq)]
pub(crate) struct StopTarget {
    pub(crate) pid: u32,
    pub(crate) birth: Birth,
    pub(crate) parent: u32,
    pub(crate) name: String,
    pub(crate) folder: PathBuf,
    /// Every port it listens on, ascending and each once; never empty.
    pub(crate) ports: Vec<u16>,
    pub(crate) kind: ToolGroup,
    pub(crate) session_pid: u32,
    pub(crate) session_birth: Birth,
}

/// One listing, and the repository and Atlas sessions a target is judged against.
pub(crate) struct Surroundings<'a> {
    pub(crate) by_pid: &'a HashMap<u32, &'a ProcessFacts>,
    pub(crate) births: &'a HashMap<u32, Birth>,
    pub(crate) worktrees: &'a [(PathBuf, String)],
    pub(crate) acp_pids: &'a [u32],
    /// Atlas's own pid.
    pub(crate) atlas: u32,
    pub(crate) folder_of: &'a dyn Fn(u32) -> Option<PathBuf>,
    pub(crate) ports_of: &'a dyn Fn(u32) -> Option<Vec<u16>>,
}

impl Surroundings<'_> {
    /// Process `pid` as a dev server that may be stopped: Node.js, Python or Java, listening on
    /// a port, run by a shell that the nearest agent program above it started, that agent working
    /// in the repository. Never an agent program, a process of an Atlas conversation, Atlas or
    /// what Atlas runs under. O(ancestor chain).
    pub(crate) fn stop_target(&self, pid: u32) -> Option<StopTarget> {
        let process = *self.by_pid.get(&pid)?;
        let chain: Vec<&ProcessFacts> = self_and_ancestors(process, self.by_pid).collect();
        let nearest_agent = chain.iter().position(|above| above.tool.is_some())?;
        let [.., started_by_agent, session] = chain.get(..=nearest_agent)? else {
            return None;
        };
        let folder = (self.folder_of)(pid)?;
        let session_folder = (self.folder_of)(session.pid);
        let kind = group_for(&process.name, process.tool);
        let ports: BTreeSet<u16> = (self.ports_of)(pid)?.into_iter().collect();

        let is_dev_server = matches!(kind, ToolGroup::Node | ToolGroup::Python | ToolGroup::Java)
            && !is_gradle_daemon_folder(&folder);
        let is_in_repository = std::iter::once(&folder)
            .chain(&session_folder)
            .any(|folder| deepest_worktree(folder, self.worktrees).is_some());
        let is_in_atlas_conversation = chain.iter().any(|above| self.acp_pids.contains(&above.pid));
        let may_be_stopped = pid > LAUNCHD_PID
            && is_dev_server
            && SHELLS.contains(&started_by_agent.name.as_str())
            && is_in_repository
            && !is_in_atlas_conversation
            && !self.is_atlas_or_above_it(pid)
            && !ports.is_empty();
        may_be_stopped.then_some(StopTarget {
            pid,
            birth: *self.births.get(&pid)?,
            parent: process.parent,
            name: process.name.clone(),
            folder,
            ports: ports.into_iter().collect(),
            kind,
            session_pid: session.pid,
            session_birth: *self.births.get(&session.pid)?,
        })
    }

    fn is_atlas_or_above_it(&self, pid: u32) -> bool {
        pid == self.atlas
            || self.by_pid.get(&self.atlas).is_some_and(|atlas| {
                self_and_ancestors(atlas, self.by_pid).any(|above| above.pid == pid)
            })
    }
}

pub(crate) trait SignalSender {
    /// One `SIGTERM` to `server`; false when it reached none.
    fn terminate(&mut self, server: ProcessKey) -> bool;
}

/// The processes that run now, not those of a table made for whoever shows them.
pub(super) fn look(computer: &impl Processes) -> Result<Listing, Unlisted> {
    listed_processes(computer)
}

/// Sends one `SIGTERM` to `offered` when one fresh listing still shows it as it was offered. False:
/// nothing was sent. macOS could still give the number to a new process in the instructions between
/// the last read of its start and the signal, accepted in
/// `docs/records/decisions/2026-11-27-workshop-control-tower-actions-ed30a160-8c82-4942-a3ca-40c0e59f1c53.md`.
pub(crate) fn terminate_if_unchanged(
    computer: &(impl Processes + Resources),
    sender: &mut impl SignalSender,
    offered: &StopTarget,
    worktrees: &[(PathBuf, String)],
    acp_pids: &[u32],
) -> bool {
    let Ok(listing) = look(computer) else {
        return false;
    };
    let surroundings = Surroundings {
        by_pid: &listing.by_pid(),
        births: &listing.births,
        worktrees,
        acp_pids,
        atlas: computer.atlas(),
        folder_of: &|pid| computer.working_folder(pid),
        ports_of: &|pid| computer.listening_ports(pid),
    };
    let now = surroundings.stop_target(offered.pid);
    now.as_ref() == Some(offered) && sender.terminate(offered.birth.key)
}

/// What a stop looks at and signals on the computer Atlas runs on.
#[cfg(target_os = "macos")]
pub(super) const fn this_computer() -> (KernelProcesses, KernelSignals) {
    (KernelProcesses, KernelSignals)
}

#[cfg(target_os = "macos")]
pub(crate) struct KernelSignals;

#[cfg(target_os = "macos")]
impl SignalSender for KernelSignals {
    fn terminate(&mut self, server: ProcessKey) -> bool {
        server.signal(Signal::TERM).is_ok()
    }
}
