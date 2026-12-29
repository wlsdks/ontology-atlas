//! Stopping one dev server Atlas did not start, as the row of its port shows it.

#[cfg(test)]
#[cfg(unix)]
pub(crate) mod tests;

use std::collections::{BTreeSet, HashSet};
use std::path::PathBuf;

use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Budget, ByteSize, Halt};
use machine_calls::process_key::ProcessKey;
use machine_facts::{Listing, ProcessFacts};

use crate::load::holder::{Holder, holder_of};
use crate::load::ports::{frees_its_ports, is_agents_own};
use crate::operations::{ServerStop, ServerStopFailure, ServerStopInput, ServerStopped};
use crate::process_signal::{StopTarget, Stops, target_now};
use crate::this_computer::ThisComputer;
use agents_at_work::asked_repository::AskedRepository;
use agents_at_work::computer::{Computer, running_now};
use agents_at_work::repository_refused::RepositoryRefused;
use git_calls::worktree_places::worktree_folders;

/// Five seconds for the server to quit.
const LOOKS_FOR_ITS_END: usize = 50;
/// Then one second in which its session, or what keeps it running, may start another.
const LOOKS_FOR_ANOTHER: usize = 10;
/// A line of the act log names at most this many ports.
const PORTS_RECORDED: usize = 8;

pub(crate) struct Server {
    repository: AskedRepository,
    key: ProcessKey,
}

/// The server, and who else of its session, or outside every one, listened on one of its ports, by their pids.
#[derive(Clone, PartialEq, Eq)]
pub(crate) struct Found {
    root: PathBuf,
    server: StopTarget,
    beside: Vec<ProcessKey>,
}

impl ThisComputer {
    /// The server with number `pid` that `is_it` knows by its start, as it is now.
    fn server(
        &self,
        repository: &AskedRepository,
        pid: u32,
        is_it: impl Fn(ProcessKey) -> bool,
    ) -> Result<Found, ServerStopFailure> {
        let root = repository
            .opened()
            .map_err(|why| ServerStopFailure::Repository(RepositoryRefused::of(why)))?;
        let worktrees = worktree_folders(&root);
        // The last read, so that nothing but the comparison stands between it and the signal.
        let computer = &*self.stops.computer;
        let listing = running_now(computer).map_err(|_| ServerStopFailure::ProcessesUnread)?;
        if !listing
            .births
            .get(&pid)
            .is_some_and(|birth| is_it(birth.key))
        {
            return Err(ServerStopFailure::Gone);
        }
        target_now(computer, &listing, pid, &worktrees)
            .and_then(|server| found(computer, &listing, root, server))
            .ok_or(ServerStopFailure::Changed)
    }
}

impl Performs<ServerStop> for ThisComputer {
    type Target = Server;
    type Seen = Found;

    fn offer(&self, row: ServerStopInput, _: &Budget) -> OfferOf<ServerStop, Self> {
        let is_the_rows =
            |key: ProcessKey| key.started().unix_seconds() == Some(i64::from(row.start_second));
        let seen = self
            .server(&row.repository_path, row.pid, is_the_rows)
            .map_err(Halt::Refused)?;
        let server = &seen.server;
        if server.ports != row.ports.as_slice() || server.session_pid() != row.session_pid {
            return Err(Halt::Refused(ServerStopFailure::Changed));
        }
        let target = Server {
            repository: row.repository_path,
            key: server.birth.key,
        };
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, target: &Server) -> Result<Found, ServerStopFailure> {
        self.server(&target.repository, target.key.pid(), |key| {
            key == target.key
        })
    }

    fn recorded(_: &Server, Found { root, server, .. }: &Found) -> Record {
        let ports = server.ports.iter().take(PORTS_RECORDED);
        ports.fold(
            Record::default()
                .in_repository(root)
                .name("program", &server.name),
            |record, port| record.number("port", u64::from(*port)),
        )
    }

    fn word(did: &ServerStopped) -> &'static str {
        match did {
            ServerStopped::Stopped { .. } => "done",
            ServerStopped::StillRunning { .. } => "still-running",
            ServerStopped::PortClosed { .. } => "port-closed",
            ServerStopped::Again { .. } => "again",
            ServerStopped::PortHeld { .. } => "port-held",
            ServerStopped::EndedUnchecked => "ended-unchecked",
        }
    }

    fn perform(
        &self,
        cleared: Cleared<'_, Server, Found>,
    ) -> Became<ServerStopped, ServerStopFailure> {
        let (stops, found) = (&self.stops, cleared.seen());
        let held = memory_of(&*stops.computer, &found.server);
        if !stops.sender.terminate(found.server.birth.key) {
            return Became::NotDone(ServerStopFailure::Changed);
        }
        let Some(has_ended) = has_ended(stops, &found.server) else {
            return Became::Unknown;
        };
        let still_there = (!has_ended).then(|| still_there(&*stops.computer, found));
        Became::Done(
            still_there
                .flatten()
                .unwrap_or_else(|| after_its_end(stops, found, held)),
        )
    }
}

/// `None` for a server whose row has no Stop, since another beside it would keep a port open.
/// O(processes × ancestor chain).
fn found(
    computer: &dyn Computer,
    listing: &Listing,
    root: PathBuf,
    server: StopTarget,
) -> Option<Found> {
    let by_pid = listing.by_pid();
    let beside: Vec<&ProcessFacts> = of_its_holder(listing, &server)
        .filter(|process| process.pid != server.pid)
        .filter(|process| !held_ports(computer, process.pid, &server.ports).is_empty())
        .collect();
    let servers = beside.iter().copied();
    let servers = servers.filter(|process| !is_agents_own(process, &by_pid));
    if !frees_its_ports(by_pid.get(&server.pid)?, servers, &by_pid) {
        return None;
    }
    let keys = beside.iter().filter_map(|process| key_in(listing, process));
    let mut beside: Vec<ProcessKey> = keys.collect();
    beside.sort_by_key(|key| key.pid());
    Some(Found {
        root,
        server,
        beside,
    })
}

/// By the last look the system answered; `None` when it refused every one.
fn has_ended(stops: &Stops, server: &StopTarget) -> Option<bool> {
    let mut has_ended = None;
    for _ in 0..LOOKS_FOR_ITS_END {
        stops.sender.pause();
        if let Ok(listing) = running_now(&*stops.computer) {
            has_ended = Some(!listing.has(server.birth.key));
            if has_ended == Some(true) {
                break;
            }
        }
    }
    has_ended
}

/// What a server that outlived the wait does; `None` when it ended after all. Ports the system does
/// not tell count as held: that it runs is known, and that it closed one is not.
fn still_there(computer: &dyn Computer, found: &Found) -> Option<ServerStopped> {
    let server = &found.server;
    let own = computer.listening_ports(server.pid);
    let listing = running_now(computer).ok();
    if listing
        .as_ref()
        .is_some_and(|now| !now.has(server.birth.key))
    {
        return None;
    }
    let Some(own) = own else {
        let ports = server.ports.clone();
        return Some(ServerStopped::StillRunning { ports });
    };
    let workers = found
        .beside
        .iter()
        .filter(|key| listing.as_ref().is_some_and(|now| now.has(**key)))
        .flat_map(|key| held_ports(computer, key.pid(), &server.ports));
    let ports: BTreeSet<u16> = own
        .into_iter()
        .filter(|port| server.ports.contains(port))
        .chain(workers)
        .collect();
    Some(if ports.is_empty() {
        ServerStopped::PortClosed {
            memory_bytes: memory_of(computer, server),
        }
    } else {
        ServerStopped::StillRunning {
            ports: ports.into_iter().collect(),
        }
    })
}

fn after_its_end(stops: &Stops, found: &Found, memory_bytes: Option<ByteSize>) -> ServerStopped {
    let computer = &*stops.computer;
    let started_again = (0..LOOKS_FOR_ANOTHER).find_map(|_| {
        stops.sender.pause();
        let ports = held_by_a_new_one(computer, found);
        (!ports.is_empty()).then_some(ports)
    });
    if let Some(ports) = started_again {
        return ServerStopped::Again { ports };
    }
    let Ok(listing) = running_now(computer) else {
        return ServerStopped::EndedUnchecked;
    };
    let ports = held_by(computer, listing.processes.iter(), &found.server.ports);
    if ports.is_empty() {
        ServerStopped::Stopped { memory_bytes }
    } else {
        ServerStopped::PortHeld { ports }
    }
}

/// The ports the server held on which a process of its session listens that did not when the
/// server was found; without a session, one of its name in its folder. O(processes × ancestor chain).
fn held_by_a_new_one(computer: &dyn Computer, found: &Found) -> Vec<u16> {
    let Found { server, beside, .. } = found;
    let Ok(listing) = running_now(computer) else {
        return vec![];
    };
    let session = server.session;
    if session.is_some_and(|session| !listing.has(session.birth.key)) {
        return vec![];
    }
    let is_like_it = |process: &ProcessFacts| {
        process.name == server.name
            && computer.working_folder(process.pid).as_ref() == Some(&server.folder)
    };
    let new = of_its_holder(&listing, server)
        .filter(|process| key_in(&listing, process).is_some_and(|key| !beside.contains(&key)))
        .filter(|process| session.is_some() || is_like_it(process));
    held_by(computer, new, &server.ports)
}

/// The processes of its session, or without one those no agent program is above.
fn of_its_holder<'a>(
    listing: &'a Listing,
    server: &StopTarget,
) -> impl Iterator<Item = &'a ProcessFacts> {
    let by_pid = listing.by_pid();
    let session: HashSet<u32> = server.session_pid().into_iter().collect();
    let holder = server
        .session_pid()
        .map_or(Holder::Outside, Holder::Session);
    listing
        .processes
        .iter()
        .filter(move |process| holder_of(process, &by_pid, &session) == holder)
}

fn key_in(listing: &Listing, process: &ProcessFacts) -> Option<ProcessKey> {
    listing.births.get(&process.pid).map(|birth| birth.key)
}

fn memory_of(computer: &dyn Computer, server: &StopTarget) -> Option<ByteSize> {
    let usage = computer.usage(server.pid)?;
    Some(ByteSize::of(usage.memory_bytes))
}

/// Which of `ports` one of `processes` listens on, ascending.
fn held_by<'a>(
    computer: &dyn Computer,
    processes: impl Iterator<Item = &'a ProcessFacts>,
    ports: &[u16],
) -> Vec<u16> {
    let held: BTreeSet<u16> = processes
        .flat_map(|process| held_ports(computer, process.pid, ports))
        .collect();
    held.into_iter().collect()
}

fn held_ports(computer: &dyn Computer, pid: u32, ports: &[u16]) -> Vec<u16> {
    let mut held = computer.listening_ports(pid).unwrap_or_default();
    held.retain(|port| ports.contains(port));
    held
}
