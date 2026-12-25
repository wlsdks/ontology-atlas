use std::collections::{HashMap, HashSet};
use std::hash::BuildHasher;
use std::path::PathBuf;

use machine_calls::process_key::ProcessKey;
use machine_calls::processes::{ProcessRecord, Processes, Unlisted};

use crate::agent_tool::{AgentTool, agent_of};
use crate::limits::MAX_ANCESTORS;

/// What the kernel says about one of the person's processes: never an argument or its environment.
#[derive(Clone, PartialEq, Eq)]
pub struct ProcessFacts {
    pub pid: u32,
    pub parent: u32,
    /// Seconds since the epoch.
    pub started_at: Option<i64>,
    pub tool: Option<AgentTool>,
    pub folder: Option<PathBuf>,
    /// The kernel's short program name (at most 16 bytes), never a path or an argument.
    pub name: String,
}

/// What tells a process from a later one with its number: its key, and its user.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Birth {
    pub key: ProcessKey,
    pub uid: u32,
}

/// One listing of the person's own processes, without their working folders. No `Default`: a
/// listing the system refused is no listing, never an empty one.
#[derive(Clone)]
pub struct Listing {
    pub processes: Vec<ProcessFacts>,
    /// By pid, for each of `processes`.
    pub births: HashMap<u32, Birth>,
}

impl Listing {
    pub fn by_pid(&self) -> HashMap<u32, &ProcessFacts> {
        by_pid(&self.processes)
    }

    /// Whether the process `key` names still runs.
    pub fn has(&self, key: ProcessKey) -> bool {
        self.births
            .get(&key.pid())
            .is_some_and(|birth| birth.key == key)
    }
}

pub(crate) fn by_pid(facts: &[ProcessFacts]) -> HashMap<u32, &ProcessFacts> {
    facts.iter().map(|fact| (fact.pid, fact)).collect()
}

/// `start` and each process above it that `by_pid` holds, nearest first.
pub fn self_and_ancestors<'a, S: BuildHasher>(
    start: &'a ProcessFacts,
    by_pid: &HashMap<u32, &'a ProcessFacts, S>,
) -> impl Iterator<Item = &'a ProcessFacts> {
    std::iter::successors(Some(start), |process| {
        by_pid
            .get(&process.parent)
            .copied()
            .filter(|parent| parent.pid != process.pid)
    })
    .take(MAX_ANCESTORS)
}

/// The processes with an agent among themselves and their ancestors: the only ones whose working
/// folder can be credited. O(processes × chain length).
pub(crate) fn under_agents(facts: &[ProcessFacts]) -> HashSet<u32> {
    let by_pid = by_pid(facts);
    facts
        .iter()
        .filter(|start| self_and_ancestors(start, &by_pid).any(|process| process.tool.is_some()))
        .map(|fact| fact.pid)
        .collect()
}

/// A listing made now, for a caller that verifies a process again before it acts on it. Whoever
/// only shows what runs asks [`MachineFacts`](crate::MachineFacts).
pub fn listed_processes(source: &(impl Processes + ?Sized)) -> Result<Listing, Unlisted> {
    let own = source.own()?;
    let births = own.iter().map(|record| {
        let birth = Birth {
            key: record.key,
            uid: record.uid,
        };
        (record.key.pid(), birth)
    });
    Ok(Listing {
        births: births.collect(),
        processes: own
            .into_iter()
            .map(|record| facts_of(record, source))
            .collect(),
    })
}

/// [`listed_processes`] with every process's working folder, for a cleanup on a press: a folder any
/// of them works in, an idle shell's included, is never removed.
pub fn with_folders(source: &impl Processes) -> Result<Vec<ProcessFacts>, Unlisted> {
    let mut facts = listed_processes(source)?.processes;
    for fact in &mut facts {
        fact.folder = source.working_folder(fact.pid);
    }
    Ok(facts)
}

fn facts_of(record: ProcessRecord, source: &(impl Processes + ?Sized)) -> ProcessFacts {
    let tool = agent_of(&record, source);
    ProcessFacts {
        pid: record.key.pid(),
        parent: record.parent,
        started_at: start_told(record.key, tool),
        tool,
        folder: None,
        name: record.name,
    }
}

/// Linux derives a start from a file it reads for each one, and only an agent's is compared.
fn start_told(key: ProcessKey, tool: Option<AgentTool>) -> Option<i64> {
    if cfg!(target_os = "linux") && tool.is_none() {
        return None;
    }
    key.started().unix_seconds()
}
