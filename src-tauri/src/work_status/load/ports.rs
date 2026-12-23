//! The servers of this account: which TCP ports each listens on, what it is, in which folder it
//! runs and for whom.

#[cfg(test)]
mod tests;

use std::collections::{BTreeSet, HashMap};
use std::path::{Path, PathBuf};

use serde::Serialize;

use super::Observed;
use super::attribute::{ToolGroup, deepest_worktree, group_for};
use super::folders::{FILE_NAME_MAX, FolderNames, Folders};
use super::holder::{Holder, agent_of};
use super::once_per_life::OncePerLife;
use super::programs::shown_name;
use crate::work_status::agent_processes::{ProcessFacts, self_and_ancestors};
use crate::work_status::agent_sessions::plain_text::PlainText;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum PortHolder {
    Session {
        pid: u32,
    },
    /// An agent the page did not send, whose own folder lies outside every listed worktree.
    OutsideAgent,
    /// Any other agent the page did not send.
    Agent,
    /// Part of macOS itself.
    Macos,
    Outside,
}

/// Names one entry of the offers Rust holds, never reused in an app run. The same process and ports
/// keep their id from sample to sample; anything else about the process stays in Rust.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct ServerStopOffer {
    pub(crate) id: u64,
}

/// The script each Node.js or Python program that listens was started with.
pub(super) type Scripts = OncePerLife<PlainText>;

/// Processes that share a row started no further apart than this.
const STARTED_TOGETHER_SECONDS: u64 = 60;

/// One server: a process that listens, or several that run a script of one name in one folder for
/// one holder and started together. An agent program's own ports have no row.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct PortRow {
    /// Ascending, each once; never empty.
    pub(crate) ports: Vec<u16>,
    pub(crate) holder: PortHolder,
    pub(crate) tool: ToolGroup,
    /// The program's name; none for one its kind tells, Node.js or Python, unless an app brought it.
    pub(crate) name: Option<PlainText>,
    /// The file name of the script it runs; none when it has none to show.
    pub(crate) script: Option<PlainText>,
    /// How many processes the row stands for; more than one is never a session's and has no Stop.
    pub(crate) processes: u32,
    /// The name of its working folder, after the name of one above it when that tells more; empty
    /// when there is none to show.
    pub(crate) folder: Vec<PlainText>,
    /// When the oldest of its processes started, in seconds since the epoch.
    pub(crate) started_at: Option<i64>,
    /// Its processes' own memory; none when not read of each.
    pub(crate) memory_bytes: Option<u64>,
    /// None: no Stop for this one.
    pub(crate) stop: Option<ServerStopOffer>,
}

/// Whether process `pid`, listening on exactly `ports` under session `session_pid`, may be stopped.
pub(super) struct StopQuestion<'a> {
    pub(super) session_pid: u32,
    pub(super) pid: u32,
    pub(super) ports: &'a [u16],
}

/// What was read of the servers beside the listing, and how it is named.
pub(super) struct ServerFacts<'a> {
    pub(super) folders: &'a Folders,
    pub(super) scripts: &'a Scripts,
    pub(super) names: &'a FolderNames<'a>,
}

/// One process that listens on a port no process above it listens on.
pub(super) struct Server<'a, 'b> {
    process: &'a Observed<'b>,
    ports: Vec<u16>,
    /// Ending it frees its ports, as far as its holder's processes tell: it holds no other port,
    /// and only what runs below it shares one.
    is_alone_on_its_ports: bool,
    /// The agent the page did not send that it runs for.
    unsent_agent: Option<u32>,
}

impl Server<'_, '_> {
    /// The processes whose working folder its row is told from. macOS's own needs none.
    pub(super) fn folders_of(&self) -> impl Iterator<Item = u32> + use<> {
        let own = (!self.is_macos_own()).then_some(self.process.fact.pid);
        own.into_iter().chain(self.unsent_agent)
    }

    /// The process and its kind, when a script's name tells more than the kind does.
    pub(super) fn script_of(&self) -> Option<(u32, ToolGroup)> {
        let kind = self.kind();
        let runs_a_script = matches!(kind, ToolGroup::Node | ToolGroup::Python);
        (runs_a_script && !self.is_macos_own() && !self.is_an_apps_own())
            .then_some((self.process.fact.pid, kind))
    }

    /// An app brought it along: the app's name tells it, and its arguments are not asked for. Under
    /// an agent it is the agent's choice of runtime.
    fn is_an_apps_own(&self) -> bool {
        self.process.holder == Holder::Outside && self.process.is_an_apps_own
    }

    fn is_macos_own(&self) -> bool {
        self.process.holder == Holder::Outside && self.process.is_macos_own
    }

    fn kind(&self) -> ToolGroup {
        group_for(&self.process.fact.name, self.process.fact.tool)
    }

    /// Both run a script of one name in one folder for one holder and started together. Never for a session's
    /// server, which a person may stop alone.
    fn shares_a_row(&self, other: &Self, facts: &ServerFacts<'_>) -> bool {
        let (own, others) = (self.process.fact, other.process.fact);
        let is_read_alike = facts
            .scripts
            .get(own.pid)
            .is_some_and(|script| facts.scripts.get(others.pid) == Some(script))
            && facts
                .folders
                .get(own.pid)
                .is_some_and(|folder| facts.folders.get(others.pid) == Some(folder));
        let started_together = own
            .started_at
            .zip(others.started_at)
            .is_some_and(|(a, b)| a.abs_diff(b) <= STARTED_TOGETHER_SECONDS);
        !matches!(self.process.holder, Holder::Session(_))
            && self.process.holder == other.process.holder
            && self.unsent_agent == other.unsent_agent
            && is_read_alike
            && started_together
    }

    fn holder(&self, ServerFacts { folders, names, .. }: &ServerFacts<'_>) -> PortHolder {
        match self.process.holder {
            Holder::Session(pid) => PortHolder::Session { pid },
            Holder::Outside if self.is_macos_own() => PortHolder::Macos,
            Holder::Outside => PortHolder::Outside,
            Holder::Unsent => {
                let agents_folder = self.unsent_agent.and_then(|agent| folders.get(agent));
                // Without a worktree to hold it against, no folder is known to lie outside.
                let is_outside = !names.worktrees.is_empty()
                    && agents_folder
                        .is_some_and(|folder| deepest_worktree(folder, names.worktrees).is_none());
                if is_outside {
                    PortHolder::OutsideAgent
                } else {
                    PortHolder::Agent
                }
            }
        }
    }
}

/// Every server but the agent programs themselves. A port a process shares with one above it, under
/// the same holder, belongs to the one above, which opened it. `None` when no process told its
/// ports. O(processes + listeners² × ancestor chain).
pub(super) fn servers<'a, 'b>(
    observed: &'a [Observed<'b>],
    by_pid: &HashMap<u32, &ProcessFacts>,
    acp_pids: &[u32],
) -> Option<Vec<Server<'a, 'b>>> {
    if observed.iter().all(|process| process.ports.is_none()) {
        return None;
    }
    let listeners: Vec<(&Observed<'_>, BTreeSet<u16>)> = observed
        .iter()
        .filter(|process| !is_agents_own(process, by_pid, acp_pids))
        .filter_map(|process| {
            let ports: BTreeSet<u16> = process.ports.iter().flatten().copied().collect();
            (!ports.is_empty()).then_some((process, ports))
        })
        .collect();
    let is_above = |above: &Observed<'_>, below: &Observed<'_>| {
        self_and_ancestors(below.fact, by_pid)
            .skip(1)
            .any(|ancestor| ancestor.pid == above.fact.pid)
    };
    let servers = listeners.iter().filter_map(|(process, ports)| {
        let sharers: Vec<&(&Observed<'_>, BTreeSet<u16>)> = listeners
            .iter()
            .filter(|(other, theirs)| {
                other.fact.pid != process.fact.pid
                    && other.holder == process.holder
                    && !theirs.is_disjoint(ports)
            })
            .collect();
        let own: Vec<u16> = ports
            .iter()
            .copied()
            .filter(|port| {
                !sharers
                    .iter()
                    .any(|(other, theirs)| theirs.contains(port) && is_above(other, process))
            })
            .collect();
        let is_alone_on_its_ports = sharers.iter().all(|(other, _)| is_above(process, other));
        (!own.is_empty()).then(|| Server {
            process,
            ports: own,
            is_alone_on_its_ports,
            unsent_agent: (process.holder == Holder::Unsent)
                .then(|| agent_of(process.fact, by_pid, acp_pids))
                .flatten(),
        })
    });
    Some(servers.collect())
}

/// The servers of each row, its oldest first. A server joins a row by its oldest, so a row spans no
/// more than the time that makes them one. O(servers × rows).
fn by_row<'s, 'a, 'b>(
    servers: &'s [Server<'a, 'b>],
    facts: &ServerFacts<'_>,
) -> Vec<Vec<&'s Server<'a, 'b>>> {
    let mut oldest_first: Vec<&Server<'_, '_>> = servers.iter().collect();
    oldest_first.sort_by_key(|server| (server.process.fact.started_at, server.process.fact.pid));
    let mut rows: Vec<Vec<&Server<'_, '_>>> = vec![];
    for server in oldest_first {
        let shared = rows.iter_mut().find(|row| {
            row.first()
                .is_some_and(|oldest| oldest.shares_a_row(server, facts))
        });
        match shared {
            Some(row) => row.push(server),
            None => rows.push(vec![server]),
        }
    }
    rows
}

/// The rows by their lowest port. `offer` is asked only about a session's server that is alone on
/// its ports. O(servers² × folder depth).
pub(super) fn port_rows(
    servers: &[Server<'_, '_>],
    facts: &ServerFacts<'_>,
    mut offer: impl FnMut(StopQuestion<'_>) -> Option<ServerStopOffer>,
) -> Vec<PortRow> {
    let names = facts.names;
    let mut rows: Vec<(Option<&Path>, PortRow)> = by_row(servers, facts)
        .iter()
        .filter_map(|sharers| {
            let server = *sharers.first()?;
            let process = server.process;
            let folder = facts.folders.get(process.fact.pid).map(PathBuf::as_path);
            let holder = server.holder(facts);
            let stop = match holder {
                PortHolder::Session { pid } if server.is_alone_on_its_ports => {
                    offer(StopQuestion {
                        session_pid: pid,
                        pid: process.fact.pid,
                        ports: &server.ports,
                    })
                }
                _ => None,
            };
            let kind = server.kind();
            let ports: BTreeSet<u16> = sharers
                .iter()
                .flat_map(|server| server.ports.iter().copied())
                .collect();
            let row = PortRow {
                ports: ports.into_iter().collect(),
                holder,
                tool: kind,
                name: (server.is_an_apps_own() || !super::is_told_by_its_kind(kind))
                    .then(|| shown_name(process.name.as_deref()?))
                    .flatten(),
                script: facts
                    .scripts
                    .get(process.fact.pid)
                    .and_then(|script| names.shown(script.text(), FILE_NAME_MAX)),
                processes: u32::try_from(sharers.len()).unwrap_or(u32::MAX),
                folder: folder.map_or_else(Vec::new, |folder| names.names(folder)),
                started_at: process.fact.started_at,
                memory_bytes: sharers
                    .iter()
                    .map(|server| server.process.usage.map(|usage| usage.memory_bytes))
                    .sum(),
                stop,
            };
            Some((folder, row))
        })
        .collect();
    let apart: Vec<Option<Vec<PlainText>>> = rows
        .iter()
        .map(|(folder, row)| {
            let folder = (*folder)?;
            let read_alike: Vec<&Path> = rows
                .iter()
                .filter(|(_, other)| reads_as(row) == reads_as(other))
                .filter_map(|(other, _)| other.filter(|other| *other != folder))
                .collect();
            (!read_alike.is_empty())
                .then(|| names.names_apart(folder, &read_alike))
                .flatten()
        })
        .collect();
    for ((_, row), apart) in rows.iter_mut().zip(apart) {
        if let Some(apart) = apart {
            row.folder = apart;
        }
    }
    let mut rows: Vec<PortRow> = rows.into_iter().map(|(_, row)| row).collect();
    rows.sort_by(|a, b| (&a.ports, a.started_at).cmp(&(&b.ports, b.started_at)));
    rows
}

/// What a row says of what the program is and where it runs.
fn reads_as(
    row: &PortRow,
) -> (
    ToolGroup,
    Option<&PlainText>,
    Option<&PlainText>,
    &[PlainText],
) {
    let PortRow {
        tool,
        name,
        script,
        folder,
        ..
    } = row;
    (*tool, name.as_ref(), script.as_ref(), folder)
}

/// The agent program or the Atlas conversation's adapter itself, not what it runs.
fn is_agents_own(
    process: &Observed<'_>,
    by_pid: &HashMap<u32, &ProcessFacts>,
    acp_pids: &[u32],
) -> bool {
    group_for(&process.fact.name, process.fact.tool) == ToolGroup::Agent
        || agent_of(process.fact, by_pid, acp_pids) == Some(process.fact.pid)
}
