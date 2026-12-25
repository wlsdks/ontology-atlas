//! Which process Atlas did not start may be stopped, told from one listing, and what a stop asks of
//! the computer: a `SIGTERM` to one process and never to a group, and looks at what became of it.

#[cfg(test)]
mod tests;

use std::collections::{BTreeSet, HashMap};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use super::load::attribute::{ToolGroup, deepest_worktree, group_for, is_gradle_daemon_folder};
use machine_calls::process_key::ProcessKey;
use machine_calls::processes::{KernelProcesses, Processes, Unlisted};
use machine_calls::resources::Resources;
use machine_facts::{Birth, Listing, ProcessFacts, listed_processes, self_and_ancestors};

/// launchd, which no signal of Atlas may name.
const LAUNCHD_PID: u32 = 1;

/// The kernel names of the shells an agent runs a command in.
const SHELLS: [&str; 8] = ["zsh", "bash", "sh", "fish", "dash", "ksh", "tcsh", "csh"];

/// One dev server that may be stopped, with every fact its offer rests on.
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

/// Where a stop reads what runs.
pub(crate) trait Computer: Processes + Resources + Send + Sync {}
impl<C: Processes + Resources + Send + Sync> Computer for C {}

pub(crate) trait SignalSender: Send + Sync {
    /// One `SIGTERM` to `server`; false when it reached none. The start time is read again right
    /// before: macOS could still give the number to a new process in the instructions between the
    /// two, accepted in
    /// `docs/records/decisions/2026-11-27-workshop-control-tower-actions-ed30a160-8c82-4942-a3ca-40c0e59f1c53.md`.
    fn terminate(&self, server: ProcessKey) -> bool;
    /// Between two looks at what became of it.
    fn pause(&self);
}

pub(crate) struct KernelSignals;

impl SignalSender for KernelSignals {
    #[cfg(unix)]
    fn terminate(&self, server: ProcessKey) -> bool {
        server.signal(machine_calls::signal::Signal::TERM).is_ok()
    }

    /// No server is offered there: nothing tells who listens.
    #[cfg(windows)]
    fn terminate(&self, _: ProcessKey) -> bool {
        false
    }

    fn pause(&self) {
        std::thread::sleep(Duration::from_millis(100));
    }
}

/// Where a stop looks, and what sends its signal.
#[derive(Clone)]
pub(crate) struct Stops {
    pub(crate) computer: Arc<dyn Computer>,
    pub(crate) sender: Arc<dyn SignalSender>,
}

impl Stops {
    pub(super) fn on_this_computer() -> Self {
        Self {
            computer: Arc::new(KernelProcesses),
            sender: Arc::new(KernelSignals),
        }
    }
}

/// The processes that run now, not those of a table made for whoever shows them.
pub(super) fn look(computer: &dyn Computer) -> Result<Listing, Unlisted> {
    listed_processes(computer)
}

/// Process `pid` of `listing` as a dev server that may be stopped, its folder and ports read now.
pub(super) fn target_now(
    computer: &dyn Computer,
    listing: &Listing,
    pid: u32,
    worktrees: &[(PathBuf, String)],
    acp_pids: &[u32],
) -> Option<StopTarget> {
    let surroundings = Surroundings {
        by_pid: &listing.by_pid(),
        births: &listing.births,
        worktrees,
        acp_pids,
        atlas: computer.atlas(),
        folder_of: &|pid| computer.working_folder(pid),
        ports_of: &|pid| computer.listening_ports(pid),
    };
    surroundings.stop_target(pid)
}
