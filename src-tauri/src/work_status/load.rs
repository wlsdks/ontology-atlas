//! What this computer spends, as the page is told it: how much memory and CPU each session's command
//! tree uses, summed by tool, who listens on which port, and how busy memory, CPU and GPU are.
//!
//! `machine-facts` reads it and knows only processes. Here one reading of it is joined with what one
//! ask knows: the granted repository's worktrees, the sessions the page shows and Atlas's own. The
//! join reads nothing, so it is made anew for each ask, and whatever names a folder, a session or a
//! stop is made in it. No path reaches the page, and a session's figure goes only to a pid it sent;
//! an agent of another folder is told by its folder's name alone.
//!
//! For a session whose step start the page sends, the cores of the programs that step started
//! are summed apart, the agent programs left out (`236a2b21`): a hung agent's spinner and a dev
//! server from before the step never look like work.

pub(super) mod agents_elsewhere;
pub(super) mod attribute;
#[cfg(test)]
pub(super) mod fake_mac;
mod folders;
pub(super) mod holder;
pub(super) mod offers;
pub(super) mod ports;
pub(super) mod programs;
pub(super) mod script_name;
#[cfg(all(test, target_os = "macos"))]
pub(super) mod stand_ins;
#[cfg(test)]
mod tests;

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::Instant;

use atlas_contract::Reading;
use machine_calls::resources;
use machine_facts::{Load, ProcessFacts, ProcessLoad, self_and_ancestors};
use serde::{Serialize, Serializer};

use agents_elsewhere::agents_elsewhere;
use attribute::{Measured, SessionLoad, ToolGroup, by_session};
use folders::FolderNames;
use holder::{Holder, holder_of};
use offers::Offers;
use ports::{PortRow, ServerFacts, port_rows, servers};
use programs::{OutsidePrograms, outside_programs};

use super::process_signal::Surroundings;

/// Session pids one ask may send; the page shows far fewer, and the rest are dropped.
const MAX_SESSION_PIDS: usize = 64;
/// A program counts for a step when it started no earlier than this before the step's record:
/// the record is written as the command starts, and a start is told in whole seconds.
const STEP_SLACK_MS: i64 = 2_000;

/// What one ask knows, which the reading does not.
#[derive(Clone, Copy)]
pub(crate) struct Asked<'a> {
    /// The granted repository the offers belong to.
    pub(crate) root: &'a Path,
    /// Those Git lists of it.
    pub(crate) worktrees: &'a [(PathBuf, String)],
    /// The person's home folder, only so it is never named.
    pub(crate) home: Option<&'a Path>,
    /// Atlas's own agent sessions.
    pub(crate) acp_pids: &'a [u32],
    /// The sessions the page shows.
    pub(crate) session_pids: &'a [u32],
    /// By session pid, when the step it shows began, in milliseconds since the epoch; `None` when
    /// the page sent none, so no step figure is made.
    pub(crate) step_starts_ms: Option<&'a HashMap<u32, i64>>,
}

#[cfg(test)]
impl<'a> Asked<'a> {
    pub(crate) fn new(
        worktrees: &'a [(PathBuf, String)],
        acp_pids: &'a [u32],
        session_pids: &'a [u32],
    ) -> Self {
        Self {
            root: Path::new("/repo"),
            worktrees,
            home: Some(Path::new(fake_mac::HOME)),
            acp_pids,
            session_pids,
            step_starts_ms: None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) enum LoadStatus {
    Read,
    /// A read macOS refused: this sample has no numbers, and the last good ones are not current.
    Failed,
}

/// macOS's own reading of memory pressure.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(rename = "MemoryPressure"))]
#[serde(rename_all = "camelCase")]
pub(crate) enum Pressure {
    Normal,
    Warning,
    Critical,
}

impl From<resources::Pressure> for Pressure {
    fn from(level: resources::Pressure) -> Self {
        match level {
            resources::Pressure::Normal => Self::Normal,
            resources::Pressure::Warning => Self::Warning,
            resources::Pressure::Critical => Self::Critical,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct MacLoad {
    pub(crate) memory_used_bytes: u64,
    pub(crate) memory_total_bytes: u64,
    /// A level macOS reports outside its documented three reads as normal: no warning on doubt.
    pub(crate) pressure: Pressure,
    /// None on the first sample.
    pub(crate) cpu_cores: Option<f64>,
    pub(crate) core_count: u32,
    /// None when this Mac reports no GPU figure.
    pub(crate) gpu_percent: Option<u8>,
    /// The Mac's 1-minute load average; none when macOS refuses it, leaving the rest standing.
    #[serde(rename = "loadAverage1")]
    pub(crate) load_average_1: Option<f64>,
}

/// What a load ask answers when it is answered at all: a sample, or that this system has no load
/// source, which no later ask can change.
#[derive(Debug, Clone, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS), ts(untagged))]
pub(crate) enum LoadAnswer {
    Read(Box<LoadRead>),
    #[cfg_attr(test, ts(as = "Reading"))]
    NoSource,
}

impl Serialize for LoadAnswer {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Read(read) => read.serialize(serializer),
            Self::NoSource => Reading::NO_SOURCE.serialize(serializer),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct LoadRead {
    pub(crate) status: LoadStatus,
    /// By session pid, only pids the page sent: each session's own command tree.
    pub(crate) sessions: BTreeMap<u32, SessionLoad>,
    pub(crate) mac: Option<MacLoad>,
    /// One row a server; none: not read in this sample.
    pub(crate) ports: Option<Vec<PortRow>>,
    /// None: not read in this sample.
    pub(crate) outside_programs: Option<OutsidePrograms>,
}

impl LoadRead {
    pub(super) fn failed() -> Self {
        Self {
            status: LoadStatus::Failed,
            sessions: BTreeMap::new(),
            mac: None,
            ports: None,
            outside_programs: None,
        }
    }
}

/// Two decimals: the page shows cores and load to one.
fn rounded(cores: f64) -> f64 {
    (cores * 100.0).round() / 100.0
}

/// The one of `acp_pids` that is `process` or above it. O(chain length).
fn acp_session_of(
    process: &ProcessFacts,
    by_pid: &HashMap<u32, &ProcessFacts>,
    acp_pids: &[u32],
) -> Option<u32> {
    self_and_ancestors(process, by_pid)
        .map(|above| above.pid)
        .find(|pid| acp_pids.contains(pid))
}

/// The nearest agent program among `process` and its ancestors whose pid is in `sent`, so a session
/// started inside another keeps its own tree. O(chain length).
fn sent_session_of(
    process: &ProcessFacts,
    by_pid: &HashMap<u32, &ProcessFacts>,
    sent: &HashSet<u32>,
) -> Option<u32> {
    self_and_ancestors(process, by_pid)
        .find(|above| above.tool.is_some() && sent.contains(&above.pid))
        .map(|session| session.pid)
}

/// One process of the reading, and who it runs for in this ask.
struct Observed<'a> {
    fact: &'a ProcessFacts,
    holder: Holder,
    load: &'a ProcessLoad,
}

impl Observed<'_> {
    /// `None` when its memory was not read.
    fn measured_for(&self, session: u32) -> Option<Measured> {
        Some(Measured {
            pid: self.fact.pid,
            started_at: self.fact.started_at,
            tool: self.fact.tool,
            name: self.fact.name.clone(),
            session,
            memory_bytes: self.load.memory_bytes?,
            cpu_cores: self.load.cores,
        })
    }
}

/// O(processes × ancestor chain).
fn observed<'a>(
    load: &'a Load,
    by_pid: &HashMap<u32, &'a ProcessFacts>,
    asked: Asked<'_>,
) -> Vec<Observed<'a>> {
    let sent: HashSet<u32> = asked.session_pids.iter().copied().collect();
    load.processes
        .iter()
        .filter_map(|process| {
            let fact = *by_pid.get(&process.pid)?;
            Some(Observed {
                fact,
                holder: holder_of(fact, by_pid, asked.acp_pids, &sent),
                load: process,
            })
        })
        .collect()
}

/// The kind says it to a person: `node` is the runtime's file, not a program's name. An agent's own
/// port has no row, so it needs no name either.
fn is_told_by_its_kind(kind: ToolGroup) -> bool {
    matches!(kind, ToolGroup::Node | ToolGroup::Python | ToolGroup::Agent)
}

/// The processes credited to a session the page sent, each under an agent program. An Atlas session
/// owns its whole tree, so an agent inside it has no figure of its own. O(processes × ancestor
/// chain).
fn measure(
    observed: &[Observed<'_>],
    by_pid: &HashMap<u32, &ProcessFacts>,
    asked: Asked<'_>,
) -> Vec<Measured> {
    let sent: HashSet<u32> = asked.session_pids.iter().copied().collect();
    observed
        .iter()
        .filter(|process| {
            self_and_ancestors(process.fact, by_pid).any(|above| above.tool.is_some())
        })
        .filter_map(|process| {
            let fact = process.fact;
            let session = match acp_session_of(fact, by_pid, asked.acp_pids) {
                Some(acp) => sent.contains(&acp).then_some(acp),
                None => sent_session_of(fact, by_pid, &sent),
            }?;
            process.measured_for(session)
        })
        .collect()
}

/// What `load` says to `asked`, each server that may be stopped named in `offers`.
/// O(processes × ancestor chain).
pub(crate) fn joined(load: &Load, asked: Asked<'_>, offers: &mut Offers, now: Instant) -> LoadRead {
    let asked = Asked {
        session_pids: asked
            .session_pids
            .get(..MAX_SESSION_PIDS)
            .unwrap_or(asked.session_pids),
        ..asked
    };
    let by_pid = load.table.listing.by_pid();
    let observed = observed(load, &by_pid, asked);
    let ports_of: HashMap<u32, &[u16]> = load
        .processes
        .iter()
        .filter_map(|process| Some((process.pid, process.ports.as_deref()?)))
        .collect();
    let surroundings = Surroundings {
        by_pid: &by_pid,
        births: &load.table.listing.births,
        worktrees: asked.worktrees,
        acp_pids: asked.acp_pids,
        atlas: load.atlas,
        folder_of: &|pid| by_pid.get(&pid)?.folder.clone(),
        ports_of: &|pid| Some(ports_of.get(&pid)?.to_vec()),
    };
    let names = FolderNames {
        worktrees: asked.worktrees,
        home: asked.home,
    };
    let ports = servers(&observed, &by_pid, asked.acp_pids).map(|servers| {
        let facts = ServerFacts {
            load,
            names: &names,
        };
        port_rows(&servers, &facts, |question| {
            let target = surroundings.stop_target(question.pid).filter(|target| {
                target.session_pid == question.session_pid && target.ports == question.ports
            })?;
            Some(offers.offer(asked.root, target, now))
        })
    });
    let measured = measure(&observed, &by_pid, asked);
    let credited_to_sessions = measured.iter().map(|process| process.pid).collect();
    let elsewhere = agents_elsewhere(
        &observed,
        &by_pid,
        asked.acp_pids,
        &names,
        &credited_to_sessions,
    );
    let computer = load.computer;
    LoadRead {
        status: LoadStatus::Read,
        sessions: session_loads(&measured, asked, load.has_rates),
        mac: Some(MacLoad {
            memory_used_bytes: computer.memory.used_bytes,
            memory_total_bytes: computer.memory.total_bytes,
            pressure: computer
                .memory
                .pressure
                .map_or(Pressure::Normal, Pressure::from),
            cpu_cores: load.busy_cores.map(rounded),
            core_count: computer.cpu.core_count,
            gpu_percent: computer.gpu_percent,
            load_average_1: computer.load_average.map(rounded),
        }),
        ports,
        outside_programs: outside_programs(&observed, elsewhere),
    }
}

fn round_cores(session: &mut SessionLoad) {
    session.cpu_cores = session.cpu_cores.map(rounded);
    for group in &mut session.groups {
        group.cpu_cores = group.cpu_cores.map(rounded);
    }
}

/// Each sent session's load, with its step's cores when the page asked for them and `has_rates`.
fn session_loads(
    measured: &[Measured],
    asked: Asked<'_>,
    has_rates: bool,
) -> BTreeMap<u32, SessionLoad> {
    let mut sessions = by_session(measured);
    for (pid, session) in &mut sessions {
        round_cores(session);
        session.step_cpu_cores = asked.step_starts_ms.map(|starts| {
            let start_ms = starts.get(pid)?;
            has_rates
                .then(|| step_cores(measured, *pid, *start_ms))?
                .map(rounded)
        });
    }
    sessions
}

/// The cores of the processes credited to session `pid` that started at or after
/// `step_start_ms - STEP_SLACK_MS`, every agent program left out: the session's own, whose
/// spinner turns while it hangs, and any other. A process whose start is unknown never counts.
/// `None` when a counted process has no rate yet. O(processes).
fn step_cores(measured: &[Measured], pid: u32, step_start_ms: i64) -> Option<f64> {
    let from_ms = step_start_ms - STEP_SLACK_MS;
    measured
        .iter()
        .filter(|process| process.session == pid && process.pid != pid)
        .filter(|process| process.tool.is_none())
        // A start is told in whole seconds: it may lie anywhere in that second.
        .filter(|process| {
            process
                .started_at
                .is_some_and(|start| start.saturating_mul(1000) + 999 >= from_ms)
        })
        .try_fold(0.0, |total, process| Some(total + process.cpu_cores?))
}

/// What a load ask on this system answers before any is made: whether it has a source at all.
pub(crate) const fn source_reading() -> Reading {
    if cfg!(target_os = "macos") {
        Reading::Known
    } else {
        Reading::NO_SOURCE
    }
}
