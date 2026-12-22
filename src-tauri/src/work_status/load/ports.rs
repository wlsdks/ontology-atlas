//! The servers of this account: which TCP ports each program listens on, what it is, in which
//! folder it runs and for whom.

#[cfg(test)]
mod tests;

use std::collections::{BTreeSet, HashMap};
use std::path::Path;

use serde::Serialize;

use super::Observed;
use super::attribute::{ToolGroup, deepest_worktree, group_for};
use super::folders::{FolderNames, Folders};
use super::holder::{Holder, agent_of};
use super::programs::shown_name;
use crate::work_status::agent_processes::{ProcessFacts, self_and_ancestors};
use crate::work_status::agent_sessions::plain_text::PlainText;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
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
#[serde(rename_all = "camelCase")]
pub(crate) struct ServerStopOffer {
    pub(crate) id: u64,
}

/// One process that listens. An agent program's own ports have no row.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PortRow {
    /// Ascending, each once; never empty.
    pub(crate) ports: Vec<u16>,
    pub(crate) holder: PortHolder,
    pub(crate) tool: ToolGroup,
    /// The program's name; `None` for one its kind tells, Node.js or Python.
    pub(crate) name: Option<PlainText>,
    /// The name of its working folder, after the name of one above it when that tells more; empty
    /// when there is none to show.
    pub(crate) folder: Vec<PlainText>,
    /// Seconds since the epoch.
    pub(crate) started_at: Option<i64>,
    /// The process's own memory; `None` when not read.
    pub(crate) memory_bytes: Option<u64>,
    /// `None`: no Stop for this one.
    pub(crate) stop: Option<ServerStopOffer>,
}

/// Whether process `pid`, listening on exactly `ports` under session `session_pid`, may be stopped.
pub(super) struct StopQuestion<'a> {
    pub(super) session_pid: u32,
    pub(super) pid: u32,
    pub(super) ports: &'a [u16],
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

    fn is_macos_own(&self) -> bool {
        self.process.holder == Holder::Outside && self.process.is_macos_own
    }

    fn kind(&self) -> ToolGroup {
        group_for(&self.process.fact.name, self.process.fact.tool)
    }

    fn holder(&self, folders: &Folders, names: &FolderNames<'_>) -> PortHolder {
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

/// A row for each server, by its lowest port. `offer` is asked only about a session's server that
/// is alone on its ports. O(servers² × folder depth).
pub(super) fn port_rows(
    servers: &[Server<'_, '_>],
    folders: &Folders,
    names: &FolderNames<'_>,
    mut offer: impl FnMut(StopQuestion<'_>) -> Option<ServerStopOffer>,
) -> Vec<PortRow> {
    let mut rows: Vec<(Option<&Path>, PortRow)> = servers
        .iter()
        .map(|server| {
            let process = server.process;
            let folder = folders.get(process.fact.pid);
            let holder = server.holder(folders, names);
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
            let row = PortRow {
                ports: server.ports.clone(),
                holder,
                tool: kind,
                name: (!super::is_told_by_its_kind(kind))
                    .then(|| shown_name(process.name.as_deref()?))
                    .flatten(),
                folder: folder.map_or_else(Vec::new, |folder| names.names(folder)),
                started_at: process.fact.started_at,
                memory_bytes: process.usage.map(|usage| usage.memory_bytes),
                stop,
            };
            (folder, row)
        })
        .collect();
    let apart: Vec<Option<Vec<PlainText>>> = rows
        .iter()
        .map(|(folder, row)| {
            let folder = (*folder)?;
            let read_alike: Vec<&Path> = rows
                .iter()
                .filter(|(_, other)| {
                    (row.tool, &row.name, &row.folder) == (other.tool, &other.name, &other.folder)
                })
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

/// The agent program or the Atlas conversation's adapter itself, not what it runs.
fn is_agents_own(
    process: &Observed<'_>,
    by_pid: &HashMap<u32, &ProcessFacts>,
    acp_pids: &[u32],
) -> bool {
    group_for(&process.fact.name, process.fact.tool) == ToolGroup::Agent
        || agent_of(process.fact, by_pid, acp_pids) == Some(process.fact.pid)
}
