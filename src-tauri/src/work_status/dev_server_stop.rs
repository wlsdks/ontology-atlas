//! Stopping one dev server Atlas did not start, as the row of its port shows it.

#[cfg(test)]
#[cfg(unix)]
mod tests;

use std::collections::HashSet;

use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Budget, ByteSize, Halt};
use machine_calls::process_key::ProcessKey;
use machine_calls::processes::Unlisted;

use super::asked_repository::AskedRepository;
use super::cleanup::grant::RepositoryRefused;
use super::load::holder::{Holder, holder_of};
use super::operations::{ServerStop, ServerStopFailure, ServerStopInput, ServerStopped};
use super::process_signal::{Computer, StopTarget, Stops, look, target_now};
use super::running::Running;
use super::worktree_folders;

/// Five seconds for the server to quit.
const LOOKS_FOR_ITS_END: usize = 50;
/// Then one second in which its session may start another.
const LOOKS_FOR_ANOTHER: usize = 10;
/// A line of the act log names at most this many ports.
const PORTS_RECORDED: usize = 8;

pub(crate) struct Server {
    repository: AskedRepository,
    key: ProcessKey,
}

impl Running {
    /// The server with number `pid` that `is_it` knows by its start, as it is now.
    fn server(
        &self,
        repository: &AskedRepository,
        pid: u32,
        is_it: impl Fn(ProcessKey) -> bool,
    ) -> Result<StopTarget, ServerStopFailure> {
        let root = repository
            .opened()
            .map_err(|why| ServerStopFailure::Repository(RepositoryRefused::of(why)))?;
        let worktrees = worktree_folders(&root);
        let acp_pids = self.agent_pids();
        // The last read, so that nothing but the comparison stands between it and the signal.
        let computer = &*self.stops.computer;
        let listing = look(computer).map_err(|_| ServerStopFailure::ProcessesUnread)?;
        if !listing
            .births
            .get(&pid)
            .is_some_and(|birth| is_it(birth.key))
        {
            return Err(ServerStopFailure::Gone);
        }
        target_now(computer, &listing, pid, &worktrees, &acp_pids).ok_or(ServerStopFailure::Changed)
    }
}

impl Performs<ServerStop> for Running {
    type Target = Server;
    type Seen = StopTarget;

    fn offer(&self, row: ServerStopInput, _: &Budget) -> OfferOf<ServerStop, Self> {
        let is_the_rows =
            |key: ProcessKey| key.started().unix_seconds() == Some(i64::from(row.start_second));
        let seen = self
            .server(&row.repository_path, row.pid, is_the_rows)
            .map_err(Halt::Refused)?;
        if seen.ports != row.ports.as_slice() || seen.session_pid != row.session_pid {
            return Err(Halt::Refused(ServerStopFailure::Changed));
        }
        let target = Server {
            repository: row.repository_path,
            key: seen.birth.key,
        };
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, target: &Server) -> Result<StopTarget, ServerStopFailure> {
        self.server(&target.repository, target.key.pid(), |key| {
            key == target.key
        })
    }

    fn recorded(_: &Server, seen: &StopTarget) -> Record {
        let ports = seen.ports.iter().take(PORTS_RECORDED);
        ports.fold(
            Record::default().name("program", &seen.name),
            |record, port| record.number("port", u64::from(*port)),
        )
    }

    fn word(did: &ServerStopped) -> &'static str {
        match did {
            ServerStopped::Stopped { .. } => "done",
            ServerStopped::StillRunning => "still-running",
            ServerStopped::Again => "again",
            ServerStopped::EndedUnchecked => "ended-unchecked",
        }
    }

    fn perform(
        &self,
        cleared: Cleared<'_, Server, StopTarget>,
    ) -> Became<ServerStopped, ServerStopFailure> {
        let (stops, server) = (&self.stops, cleared.seen());
        let usage = stops.computer.usage(server.pid);
        if !stops.sender.terminate(server.birth.key) {
            return Became::NotDone(ServerStopFailure::Changed);
        }
        match has_ended(stops, server) {
            Some(true) => Became::Done(after_its_end(
                stops,
                server,
                &self.agent_pids(),
                usage.map(|usage| ByteSize::of(usage.memory_bytes)),
            )),
            Some(false) => Became::Done(ServerStopped::StillRunning),
            None => Became::Unknown,
        }
    }
}

/// By the last look the system answered; `None` when it refused every one.
fn has_ended(stops: &Stops, server: &StopTarget) -> Option<bool> {
    let mut has_ended = None;
    for _ in 0..LOOKS_FOR_ITS_END {
        stops.sender.pause();
        if let Ok(listing) = look(&*stops.computer) {
            has_ended = Some(!listing.has(server.birth.key));
            if has_ended == Some(true) {
                break;
            }
        }
    }
    has_ended
}

fn after_its_end(
    stops: &Stops,
    server: &StopTarget,
    acp_pids: &[u32],
    memory_bytes: Option<ByteSize>,
) -> ServerStopped {
    let started_again = (0..LOOKS_FOR_ANOTHER).any(|_| {
        stops.sender.pause();
        session_listens(&*stops.computer, server, acp_pids)
    });
    if started_again {
        return ServerStopped::Again;
    }
    match any_process_listens(&*stops.computer, &server.ports) {
        Ok(true) => ServerStopped::StillRunning,
        Ok(false) => ServerStopped::Stopped { memory_bytes },
        Err(_) => ServerStopped::EndedUnchecked,
    }
}

/// Whether a process of the server's session listens on a port the server held.
/// O(processes × ancestor chain).
fn session_listens(computer: &dyn Computer, server: &StopTarget, acp_pids: &[u32]) -> bool {
    let Ok(listing) = look(computer) else {
        return false;
    };
    if !listing.has(server.session_birth.key) {
        return false;
    }
    let by_pid = listing.by_pid();
    let session = HashSet::from([server.session_pid]);
    listing.processes.iter().any(|process| {
        holder_of(process, &by_pid, acp_pids, &session) == Holder::Session(server.session_pid)
            && listens(computer, process.pid, &server.ports)
    })
}

fn any_process_listens(computer: &dyn Computer, held: &[u16]) -> Result<bool, Unlisted> {
    let listing = look(computer)?;
    let mut processes = listing.processes.iter();
    Ok(processes.any(|process| listens(computer, process.pid, held)))
}

fn listens(computer: &dyn Computer, pid: u32, held: &[u16]) -> bool {
    let ports = computer.listening_ports(pid);
    ports.is_some_and(|ports| ports.iter().any(|port| held.contains(port)))
}
