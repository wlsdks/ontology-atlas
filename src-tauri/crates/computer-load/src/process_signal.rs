//! Which process Atlas did not start may be stopped, told from one listing, and what a stop asks of
//! the computer: a `SIGTERM` to one process and never to a group, and looks at what became of it.

#[cfg(test)]
mod tests;

use std::collections::{BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use crate::load::attribute::{ToolGroup, group_for, is_gradle_daemon_folder};
use agents_at_work::computer::{Computer, this_computer};
use agents_at_work::worktrees_listed::deepest_worktree;
use machine_calls::process_key::ProcessKey;
use machine_facts::{Birth, Listing, ProcessFacts, Program, SHELLS, self_and_ancestors};

/// launchd, which no signal of Atlas may name.
const LAUNCHD_PID: u32 = 1;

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
    /// None: no agent program is above it.
    pub(crate) session: Option<Session>,
}

/// The agent program a server runs for.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) struct Session {
    pub(crate) pid: u32,
    pub(crate) birth: Birth,
}

impl StopTarget {
    pub(crate) fn session_pid(&self) -> Option<u32> {
        self.session.map(|session| session.pid)
    }
}

/// One listing, and the repository a target is judged against.
pub(crate) struct Surroundings<'a> {
    pub(crate) by_pid: &'a HashMap<u32, &'a ProcessFacts>,
    pub(crate) births: &'a HashMap<u32, Birth>,
    pub(crate) worktrees: &'a [(PathBuf, String)],
    /// Atlas's own pid.
    pub(crate) atlas: u32,
    pub(crate) folder_of: &'a dyn Fn(u32) -> Option<PathBuf>,
    pub(crate) ports_of: &'a dyn Fn(u32) -> Option<Vec<u16>>,
    /// Whether its program is known to be neither an app's nor the system's.
    pub(crate) is_a_persons_own: &'a dyn Fn(u32) -> bool,
    /// Whether a folder is the top of a checkout of its own.
    pub(crate) is_a_checkout: &'a dyn Fn(&Path) -> bool,
}

pub(crate) fn holds_a_git_entry(folder: &Path) -> bool {
    folder.join(".git").exists()
}

impl Surroundings<'_> {
    /// Process `pid` as a dev server that may be stopped, listening on a port. Under an agent program:
    /// Node.js, Python or Java, run by a shell the nearest one started, and one of the two works in the
    /// repository. Under none: Node.js or Python, as a Java build at work looks like a server; it works
    /// there itself and in no checkout inside it, and a person started it. Never an agent program, Atlas or
    /// what Atlas runs under. O(ancestor chain + folder depth).
    pub(crate) fn stop_target(&self, pid: u32) -> Option<StopTarget> {
        let process = *self.by_pid.get(&pid)?;
        let chain: Vec<&ProcessFacts> = self_and_ancestors(process, self.by_pid).collect();
        let folder = (self.folder_of)(pid)?;
        let is_here = |folder: &Path| deepest_worktree(folder, self.worktrees).is_some();
        let nearest_agent = chain.iter().position(|above| above.tool.is_some());
        let session = if let Some(nearest_agent) = nearest_agent {
            let [.., started_by_agent, session] = chain.get(..=nearest_agent)? else {
                return None;
            };
            let session_is_here = || (self.folder_of)(session.pid).is_some_and(|it| is_here(&it));
            if !SHELLS.contains(&started_by_agent.name.as_str())
                || !(is_here(&folder) || session_is_here())
            {
                return None;
            }
            Some(Session {
                pid: session.pid,
                birth: *self.births.get(&session.pid)?,
            })
        } else {
            if !self.is_of_this_repository(&folder) || !self.was_started_by_a_person(&chain) {
                return None;
            }
            None
        };
        let kind = group_for(&process.name, process.tool);
        let ports: BTreeSet<u16> = (self.ports_of)(pid)?.into_iter().collect();

        let is_dev_server = match kind {
            ToolGroup::Node | ToolGroup::Python => true,
            ToolGroup::Java => session.is_some() && !is_gradle_daemon_folder(&folder),
            _ => false,
        };
        let may_be_stopped = pid > LAUNCHD_PID
            && is_dev_server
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
            session,
        })
    }

    /// Not of a checkout that lies inside a listed worktree, which is another project.
    fn is_of_this_repository(&self, folder: &Path) -> bool {
        deepest_worktree(folder, self.worktrees).is_some_and(|top| {
            !folder
                .ancestors()
                .take_while(|inside| *inside != top)
                .any(|inside| (self.is_a_checkout)(inside))
        })
    }

    /// `chain` runs from a server upwards. What Atlas starts itself is a shell of a terminal, or an agent,
    /// also one [`machine_facts::AgentTool`] does not know.
    fn was_started_by_a_person(&self, chain: &[&ProcessFacts]) -> bool {
        let is_shell = |process: &ProcessFacts| SHELLS.contains(&process.name.as_str());
        let is_started_by_atlas = chain.windows(2).any(
            |pair| matches!(pair, [below, above] if above.pid == self.atlas && !is_shell(below)),
        );
        !is_started_by_atlas
            && chain
                .iter()
                .take_while(|above| !is_shell(above))
                .all(|above| above.pid != self.atlas && (self.is_a_persons_own)(above.pid))
    }

    fn is_atlas_or_above_it(&self, pid: u32) -> bool {
        pid == self.atlas
            || self.by_pid.get(&self.atlas).is_some_and(|atlas| {
                self_and_ancestors(atlas, self.by_pid).any(|above| above.pid == pid)
            })
    }
}

pub trait SignalSender: Send + Sync {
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
pub struct Stops {
    pub computer: Arc<dyn Computer>,
    pub sender: Arc<dyn SignalSender>,
}

impl Stops {
    pub(super) fn on_this_computer() -> Self {
        Self {
            computer: this_computer(),
            sender: Arc::new(KernelSignals),
        }
    }
}

/// Process `pid` of `listing` as a dev server that may be stopped, its folder and ports read now.
pub(super) fn target_now(
    computer: &dyn Computer,
    listing: &Listing,
    pid: u32,
    worktrees: &[(PathBuf, String)],
) -> Option<StopTarget> {
    let surroundings = Surroundings {
        by_pid: &listing.by_pid(),
        births: &listing.births,
        worktrees,
        atlas: computer.atlas(),
        folder_of: &|pid| computer.working_folder(pid),
        ports_of: &|pid| computer.listening_ports(pid),
        is_a_persons_own: &|pid| {
            let file = computer.executable(pid);
            file.is_some_and(|file| Program::is_a_persons_own(&file))
        },
        is_a_checkout: &holds_a_git_entry,
    };
    surroundings.stop_target(pid)
}
