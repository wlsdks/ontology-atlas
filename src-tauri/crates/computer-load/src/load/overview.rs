//! One reading of this computer in a few lines, as the menu bar's panel shows it: how full its cores
//! and its memory are, who holds the most of each, and what listens on which port.
//!
//! No path leaves this module. A session the panel lists is told by its pid, which the panel has a
//! name for, and every other agent by the name of its worktree or folder.

#[cfg(test)]
mod tests;

use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};

use machine_calls::resources::Memory;
use machine_facts::{Load, ProcessFacts};

use super::attribute::ToolGroup;
use super::folders::FolderNames;
use super::holder::{Holder, agent_of};
use super::ports::{PortHolder, PortRow, ServerFacts, port_rows, servers};
use super::{Asked, Observed, observed};
use agents_at_work::plain_text::PlainText;
use git_calls::worktree_places::worktree_folders;

/// What the panel knows and the reading does not.
#[derive(Clone, Copy)]
pub struct Known<'a> {
    /// Every repository with a session in the panel.
    pub repositories: &'a [PathBuf],
    /// The person's home folder, only so it is never named.
    pub home: Option<&'a Path>,
    /// The sessions the panel lists.
    pub session_pids: &'a [u32],
}

#[derive(Debug, Clone, PartialEq)]
pub struct Overview {
    /// The cores kept busy; `None` until a second reading makes a rate.
    pub busy_cores: Option<f64>,
    pub core_count: u32,
    pub memory: Memory,
    pub holders: Vec<Held>,
    /// Sessions first, then other agents, then what runs a server, then apps; each by lowest port.
    /// `None` when macOS told no ports.
    pub ports: Option<Vec<PortLine>>,
}

/// Everything that runs for one holder.
#[derive(Debug, Clone, PartialEq)]
pub struct Held {
    pub by: By,
    /// `None` until a second reading makes a rate.
    pub cores: Option<f64>,
    pub memory_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum By {
    /// A session of the panel, by its pid.
    Session(u32),
    /// An agent the panel does not list, by its worktree or folder.
    Agent(String),
    /// A program no agent started.
    Program(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PortLine {
    /// Ascending; never empty.
    pub ports: Vec<u16>,
    /// The script, the program or, where neither has a name to show, its kind.
    pub program: String,
    pub runs: Runs,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum Runs {
    ForSession(u32),
    InFolder(String),
    AsPartOfMacos,
    /// An app, or a server whose folder has no name to show.
    OnItsOwn,
}

/// Reads which worktrees the repositories have, then O(processes × (ancestor chain + worktrees) +
/// servers²).
pub fn overview(load: &Load, known: Known<'_>) -> Overview {
    let worktrees: Vec<_> = (known.repositories.iter())
        .flat_map(|repository| worktree_folders(repository))
        .collect();
    among(load, known, &worktrees)
}

fn among(load: &Load, known: Known<'_>, worktrees: &[(PathBuf, String)]) -> Overview {
    let asked = Asked {
        worktrees,
        home: known.home,
        session_pids: known.session_pids,
        step_starts_ms: None,
    };
    let names = FolderNames {
        worktrees,
        home: known.home,
    };
    let by_pid = load.table.listing.by_pid();
    let observed = observed(load, &by_pid, asked);
    let facts = ServerFacts {
        load,
        names: &names,
    };
    let rows = servers(&observed, &by_pid).map(|servers| port_rows(&servers, &facts, |_| false));
    Overview {
        busy_cores: load.busy_cores,
        core_count: load.computer.cpu.core_count,
        memory: load.computer.memory,
        holders: holders(&observed, &by_pid, &names),
        ports: rows.map(port_lines),
    }
}

fn holders(
    observed: &[Observed<'_>],
    by_pid: &HashMap<u32, &ProcessFacts>,
    names: &FolderNames<'_>,
) -> Vec<Held> {
    let mut held: HashMap<By, Held> = HashMap::new();
    for process in observed {
        let Some(memory_bytes) = process.load.memory_bytes else {
            continue;
        };
        let Some(by) = by_whom(process, by_pid, names) else {
            continue;
        };
        let sum = held.entry(by.clone()).or_insert(Held {
            by,
            cores: None,
            memory_bytes: 0,
        });
        sum.memory_bytes += memory_bytes;
        if let Some(cores) = process.load.cores {
            sum.cores = Some(sum.cores.unwrap_or_default() + cores);
        }
    }
    let mut held: Vec<Held> = held.into_values().collect();
    held.sort_by(|one, other| {
        (other.memory_bytes.cmp(&one.memory_bytes))
            .then_with(|| name_of(&one.by).cmp(&name_of(&other.by)))
    });
    held
}

fn name_of(by: &By) -> (u32, &str) {
    match by {
        By::Session(pid) => (*pid, ""),
        By::Agent(name) | By::Program(name) => (0, name),
    }
}

/// `None` for one that has no name to show.
fn by_whom(
    process: &Observed<'_>,
    by_pid: &HashMap<u32, &ProcessFacts>,
    names: &FolderNames<'_>,
) -> Option<By> {
    match process.holder {
        Holder::Session(pid) => Some(By::Session(pid)),
        Holder::Unsent => {
            let agent = by_pid.get(&agent_of(process.fact, by_pid)?)?;
            let folder = agent.folder.as_deref()?;
            Some(By::Agent(text(names.names(folder).first()?)))
        }
        Holder::Outside => {
            let name = &process.load.program.as_ref()?.name;
            Some(By::Program(text(&super::programs::shown_name(name)?)))
        }
    }
}

fn text(name: &PlainText) -> String {
    name.text().to_string()
}

/// One line a server, and one for all the processes of an app, whose helpers each hold a port.
fn port_lines(rows: Vec<PortRow>) -> Vec<PortLine> {
    let (mut servers, others): (Vec<PortRow>, Vec<PortRow>) =
        rows.into_iter().partition(is_a_server);
    servers.sort_by_key(|row| (rank(row.holder), row.ports.first().copied()));
    let mut lines: Vec<PortLine> = servers.iter().map(line_of).collect();
    let mut apps: Vec<PortLine> = vec![];
    for row in &others {
        let line = PortLine {
            runs: if row.holder == PortHolder::Macos {
                Runs::AsPartOfMacos
            } else {
                Runs::OnItsOwn
            },
            ..line_of(row)
        };
        let same = |app: &&mut PortLine| app.program == line.program && app.runs == line.runs;
        match apps.iter_mut().find(same) {
            Some(app) => {
                let ports: BTreeSet<u16> = app.ports.iter().chain(&line.ports).copied().collect();
                app.ports = ports.into_iter().collect();
            }
            None => apps.push(line),
        }
    }
    apps.sort_by_key(|app| app.ports.first().copied());
    lines.extend(apps);
    lines
}

const fn rank(holder: PortHolder) -> u8 {
    match holder {
        PortHolder::Session { .. } => 0,
        PortHolder::OutsideAgent | PortHolder::Agent => 1,
        PortHolder::Outside | PortHolder::Macos => 2,
    }
}

/// What an agent started, and outside one what runs a script or a server's kind of program in a folder.
fn is_a_server(row: &PortRow) -> bool {
    match row.holder {
        PortHolder::Session { .. } | PortHolder::OutsideAgent | PortHolder::Agent => true,
        PortHolder::Macos => false,
        PortHolder::Outside => {
            let runs_a_server = matches!(
                row.tool,
                ToolGroup::Node | ToolGroup::Python | ToolGroup::Java
            );
            row.script.is_some() || (runs_a_server && !row.folder.is_empty())
        }
    }
}

fn line_of(row: &PortRow) -> PortLine {
    let named = row.script.as_ref().or(row.name.as_ref()).map(text);
    let kind = match row.tool {
        ToolGroup::Python => "Python",
        ToolGroup::Java => "Java",
        _ => "Node.js",
    };
    let runs = match row.holder {
        PortHolder::Session { pid } => Runs::ForSession(pid),
        PortHolder::Macos => Runs::AsPartOfMacos,
        _ => (row.folder.first()).map_or(Runs::OnItsOwn, |folder| Runs::InFolder(text(folder))),
    };
    PortLine {
        ports: row.ports.clone(),
        program: named.unwrap_or_else(|| kind.to_string()),
        runs,
    }
}

impl Overview {
    /// How many ports are listened on, as Work counts them.
    pub fn port_count(&self) -> usize {
        let lines = self.ports.iter().flatten();
        let ports: HashSet<u16> = lines.flat_map(|line| line.ports.iter().copied()).collect();
        ports.len()
    }
}
