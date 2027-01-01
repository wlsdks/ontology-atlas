//! The servers of this account: which TCP ports each listens on, what it is, in which folder it
//! runs and for whom.

#[cfg(test)]
mod tests;

use std::collections::{BTreeSet, HashMap};
use std::path::Path;

use serde::Serialize;

use super::Observed;
use super::attribute::{ToolGroup, group_for};
use super::folders::{FolderNames, ServerWorktreeId};
use super::holder::{Holder, agent_of};
use super::programs::{shown_app, shown_name};
use agents_at_work::plain_text::PlainText;
use agents_at_work::script_name::FILE_NAME_MAX;
use machine_facts::{Load, ProcessFacts, Program, self_and_ancestors};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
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

const AIRPLAY_PORTS: [u16; 2] = [5000, 7000];

/// One server: one process that listens, so that each can be stopped by itself. An agent program's own
/// ports have no row.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct PortRow {
    /// Ascending, each once; never empty.
    pub(crate) ports: Vec<u16>,
    pub(crate) holder: PortHolder,
    pub(crate) tool: ToolGroup,
    /// A server a person or an agent started, whoever holds it; an app or a part of macOS that listens is
    /// none. With a holder that is no session, nobody here answers for it.
    pub(crate) is_server: bool,
    /// The program's name; none for one its kind tells, Node.js or Python, unless an app brought it.
    pub(crate) name: Option<PlainText>,
    /// The bundle identifier of the app it belongs to, as in the list of outside programs; none for a
    /// program that is no app's, and for any that runs for an agent.
    pub(crate) app: Option<PlainText>,
    /// macOS's AirPlay receiver on one of the two ports it takes, which the person can switch off.
    pub(crate) is_airplay: bool,
    /// The file name of the script it runs; none when it has none to show.
    pub(crate) script: Option<PlainText>,
    /// The name of its working folder, after the name of one above it when that tells more; empty
    /// when there is none to show.
    pub(crate) folder: Vec<PlainText>,
    /// None where its working folder lies in no worktree of the open repository, or was not read.
    pub(crate) worktree_id: Option<ServerWorktreeId>,
    /// When it started, in seconds since the epoch.
    pub(crate) started_at: Option<i64>,
    /// Its own memory; none when not read.
    pub(crate) memory_bytes: Option<u64>,
    /// The process a stop names, with the start and the ports of this row; none: no Stop for it.
    pub(crate) stop_pid: Option<u32>,
}

impl PortRow {
    /// What an agent holds, whatever it is; outside them what runs a script, or a server's kind of
    /// program in a folder of its own or without an app's name.
    fn runs_a_server(&self) -> bool {
        match self.holder {
            PortHolder::Session { .. } | PortHolder::OutsideAgent | PortHolder::Agent => true,
            PortHolder::Macos => false,
            PortHolder::Outside => {
                let is_a_servers_kind = matches!(
                    self.tool,
                    ToolGroup::Node | ToolGroup::Python | ToolGroup::Java
                );
                self.script.is_some()
                    || (is_a_servers_kind && (!self.folder.is_empty() || self.name.is_none()))
            }
        }
    }
}

/// Whether process `pid`, listening on exactly `ports` under session `session_pid` or under no agent
/// program, may be stopped.
pub(super) struct StopQuestion<'a> {
    pub(super) session_pid: Option<u32>,
    pub(super) pid: u32,
    pub(super) ports: &'a [u16],
}

/// What was read of the servers, and how it is named.
pub(super) struct ServerFacts<'a> {
    pub(super) load: &'a Load,
    pub(super) names: &'a FolderNames<'a>,
    /// A folder outside that has the name of a worktree is told by one above it too.
    pub(super) is_told_from_worktrees: bool,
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
    pub(super) fn pid(&self) -> u32 {
        self.process.fact.pid
    }

    pub(super) fn folder<'l>(&self, load: &'l Load) -> Option<&'l Path> {
        load.folder(self.process.fact.pid)
            .filter(|_| !self.is_macos_own())
    }

    fn script<'l>(&self, load: &'l Load) -> Option<&'l str> {
        load.script(self.process.fact.pid)
            .filter(|_| !self.is_macos_own() && !self.is_an_apps_own())
    }

    /// An app brought it along: the app's name tells it. Under an agent it is the agent's choice of
    /// runtime.
    fn is_an_apps_own(&self) -> bool {
        self.is_outside_and(|program| program.is_an_apps_own)
    }

    fn is_macos_own(&self) -> bool {
        self.is_outside_and(|program| program.is_the_systems_own)
    }

    fn is_outside_and(&self, says: impl Fn(&Program) -> bool) -> bool {
        self.process.holder == Holder::Outside
            && self.process.load.program.as_ref().is_some_and(says)
    }

    fn kind(&self) -> ToolGroup {
        group_for(&self.process.fact.name, self.process.fact.tool)
    }

    fn holder(&self, ServerFacts { load, names, .. }: &ServerFacts<'_>) -> PortHolder {
        match self.process.holder {
            Holder::Session(pid) => PortHolder::Session { pid },
            Holder::Outside if self.is_macos_own() => PortHolder::Macos,
            Holder::Outside => PortHolder::Outside,
            Holder::Unsent => {
                let agents_folder = self.unsent_agent.and_then(|agent| load.folder(agent));
                if agents_folder.is_some_and(|folder| names.is_outside(folder)) {
                    PortHolder::OutsideAgent
                } else {
                    PortHolder::Agent
                }
            }
        }
    }
}

/// Whether ending `server` frees its ports, when `sharing` are the others of its holder that listen on
/// one: only what runs below it may. O(sharing × ancestor chain).
pub(crate) fn frees_its_ports<'a>(
    server: &ProcessFacts,
    mut sharing: impl Iterator<Item = &'a ProcessFacts>,
    by_pid: &HashMap<u32, &ProcessFacts>,
) -> bool {
    sharing.all(|other| {
        self_and_ancestors(other, by_pid)
            .skip(1)
            .any(|above| above.pid == server.pid)
    })
}

/// Every server but the agent programs themselves. A port a process shares with one above it, under
/// the same holder, belongs to the one above, which opened it. `None` when no process told its
/// ports. O(processes + listeners² × ancestor chain).
pub(super) fn servers<'a, 'b>(
    observed: &'a [Observed<'b>],
    by_pid: &HashMap<u32, &ProcessFacts>,
) -> Option<Vec<Server<'a, 'b>>> {
    if observed.iter().all(|process| process.load.ports.is_none()) {
        return None;
    }
    let listeners: Vec<(&Observed<'_>, BTreeSet<u16>)> = observed
        .iter()
        .filter(|process| !is_agents_own(process.fact, by_pid))
        .filter_map(|process| {
            let ports: BTreeSet<u16> = process.load.ports.iter().flatten().copied().collect();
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
        let sharing = sharers.iter().map(|(other, _)| other.fact);
        let is_alone_on_its_ports = frees_its_ports(process.fact, sharing, by_pid);
        (!own.is_empty()).then(|| Server {
            process,
            ports: own,
            is_alone_on_its_ports,
            unsent_agent: (process.holder == Holder::Unsent)
                .then(|| agent_of(process.fact, by_pid))
                .flatten(),
        })
    });
    Some(servers.collect())
}

/// The rows by their lowest port. `may_stop` is asked only about a server of a session or of no
/// agent that is alone on its ports. O(servers² × folder depth).
pub(super) fn port_rows(
    servers: &[Server<'_, '_>],
    facts: &ServerFacts<'_>,
    may_stop: impl Fn(&StopQuestion<'_>) -> bool,
) -> Vec<PortRow> {
    let names = facts.names;
    let mut rows: Vec<(Option<&Path>, PortRow)> = servers
        .iter()
        .map(|server| {
            let process = server.process;
            let folder = server.folder(facts.load);
            let holder = server.holder(facts);
            let session_pid = match holder {
                PortHolder::Session { pid } => Some(Some(pid)),
                PortHolder::Outside => Some(None),
                PortHolder::OutsideAgent | PortHolder::Agent | PortHolder::Macos => None,
            };
            let stop_pid = session_pid
                .filter(|_| server.is_alone_on_its_ports)
                .map(|session_pid| StopQuestion {
                    session_pid,
                    pid: process.fact.pid,
                    ports: &server.ports,
                })
                .filter(&may_stop)
                .map(|question| question.pid);
            let kind = server.kind();
            let mut row = PortRow {
                ports: server.ports.clone(),
                holder,
                tool: kind,
                name: (server.is_an_apps_own() || !super::is_told_by_its_kind(kind))
                    .then(|| shown_name(&process.load.program.as_ref()?.name))
                    .flatten(),
                app: (process.holder == Holder::Outside)
                    .then(|| shown_app(process.load.program.as_ref()?))
                    .flatten(),
                script: server
                    .script(facts.load)
                    .and_then(|script| names.shown(script, FILE_NAME_MAX)),
                folder: folder.map_or_else(Vec::new, |folder| names.names(folder)),
                worktree_id: folder.and_then(|folder| names.worktree_id(folder)),
                started_at: process.fact.started_at,
                memory_bytes: process.load.memory_bytes,
                stop_pid,
                is_server: false,
                is_airplay: holder == PortHolder::Macos
                    && process.load.program.as_ref().is_some_and(receives_airplay)
                    && AIRPLAY_PORTS.iter().any(|port| server.ports.contains(port)),
            };
            row.is_server = row.runs_a_server();
            (folder, row)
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
                .chain(
                    (facts.is_told_from_worktrees)
                        .then(|| names.namesakes(folder))
                        .into_iter()
                        .flatten(),
                )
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

fn receives_airplay(program: &Program) -> bool {
    // Control Center held the receiver's ports until macOS gave it a program of its own.
    matches!(
        program.app.as_deref(),
        Some("com.apple.controlcenter" | "com.apple.airplay.receiver")
    )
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

/// The agent program itself, not what it runs.
pub(crate) fn is_agents_own(process: &ProcessFacts, by_pid: &HashMap<u32, &ProcessFacts>) -> bool {
    group_for(&process.name, process.tool) == ToolGroup::Agent
        || agent_of(process, by_pid) == Some(process.pid)
}
