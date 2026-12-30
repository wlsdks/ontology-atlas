//! The servers that ended since Atlas started, as one reading after another tells it. In memory alone.

#[cfg(test)]
mod tests;

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::slice;
use std::time::{Duration, SystemTime};

use actor_kit::Moment as Began;
use agents_at_work::plain_text::PlainText;
use atlas_contract::{Moment, wire};
use machine_calls::process_key::ProcessKey;
use machine_facts::Load;

use super::attribute::ToolGroup;
use super::folders::{FolderNames, ServerWorktreeId};
use super::ports::{ServerFacts, port_rows, servers};
use super::{Asked, observed};

const MOST_TOLD: usize = 5;
/// Of every repository together.
const MOST_KEPT: usize = 100;
/// Two readings of a page that asks each 5 s, one of them missed.
const ONE_MOMENT: Duration = Duration::from_secs(12);

/// A server of the repository that ended while Atlas ran.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ServerEnded {
    /// Ascending, never empty: those it listened on when it was last seen listening.
    pub(crate) ports: Vec<u16>,
    /// The program's name; `null` where `runtime` says it, or it had none to show.
    pub(crate) name: Option<String>,
    pub(crate) runtime: Option<ServerRuntime>,
    /// The file name of the script it ran; `null` when it had none to show.
    pub(crate) script: Option<String>,
    /// The name of its working folder, after its worktree's when that is another.
    pub(crate) folder: Vec<String>,
    pub(crate) worktree_id: ServerWorktreeId,
    pub(crate) started_at: Option<Moment>,
    pub(crate) ended: ServerEnd,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ServerRuntime {
    Node,
    Python,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ServerEnd {
    /// To 12 seconds: when it was first missed.
    At { at: Moment },
    /// Nobody looked in between.
    Between {
        last_seen_at: Moment,
        missed_at: Moment,
    },
}

#[derive(Debug, Clone)]
struct Seen {
    ports: Vec<u16>,
    name: Option<PlainText>,
    runtime: Option<ServerRuntime>,
    script: Option<PlainText>,
    folder: PathBuf,
    /// In seconds since the epoch.
    started_at: Option<i64>,
    last_seen_ms: i64,
}

struct Gone {
    process: ProcessKey,
    seen: Seen,
    missed_ms: i64,
}

#[derive(Default)]
pub(crate) struct ServersEnded {
    /// When the newest reading taken began: two asks may share one, or come out of order.
    read: Option<Began>,
    running: HashMap<ProcessKey, Seen>,
    /// The newest last.
    gone: Vec<Gone>,
}

impl ServersEnded {
    /// Takes one reading in. One that told no ports says nothing of who is gone.
    pub(crate) fn take(&mut self, load: &Load, home: Option<&Path>) {
        let began = load.began();
        if self.read.is_some_and(|read| read >= began) {
            return;
        }
        let at_ms = confined_files::epoch_milliseconds(SystemTime::now())
            .saturating_sub(i64::try_from(began.ago().as_millis()).unwrap_or(i64::MAX));
        self.take_at(load, home, at_ms);
    }

    fn take_at(&mut self, load: &Load, home: Option<&Path>, at_ms: i64) {
        let Some(listening) = listening(load, home, at_ms) else {
            return;
        };
        self.read = Some(load.began());
        let births = &load.table.listing.births;
        let there = load.processes.iter();
        let there: HashSet<_> = there
            .filter_map(|process| Some(births.get(&process.pid)?.key))
            .collect();
        // One that closed its ports and still runs has not ended.
        let (running, gone): (HashMap<_, _>, HashMap<_, _>) = std::mem::take(&mut self.running)
            .into_iter()
            .partition(|(process, _)| there.contains(process));
        self.running = running;
        for seen in self.running.values_mut() {
            seen.last_seen_ms = at_ms;
        }
        self.running.extend(listening);
        self.gone.retain(|one| !there.contains(&one.process));
        let mut gone: Vec<_> = gone
            .into_iter()
            .map(|(process, seen)| Gone {
                process,
                seen,
                missed_ms: at_ms,
            })
            .collect();
        gone.sort_by(|a, b| {
            let of = |one: &Gone| (one.seen.started_at, one.seen.ports.clone());
            of(a).cmp(&of(b))
        });
        self.gone.append(&mut gone);
        let over = self.gone.len().saturating_sub(MOST_KEPT);
        self.gone.drain(..over);
    }

    /// Those whose folder lies in one of `worktrees`, the newest first. O(kept × worktrees).
    pub(crate) fn of(
        &self,
        worktrees: &[(PathBuf, String)],
        home: Option<&Path>,
    ) -> Vec<ServerEnded> {
        let names = FolderNames { worktrees, home };
        let newest_first = self.gone.iter().rev();
        let of_these =
            newest_first.filter_map(|one| Some((one, names.worktree_id(&one.seen.folder)?)));
        let told = of_these.take(MOST_TOLD).filter_map(|(one, worktree_id)| {
            Some(ServerEnded {
                ports: one.seen.ports.clone(),
                name: text(one.seen.name.as_ref()),
                runtime: one.seen.runtime,
                script: text(one.seen.script.as_ref()),
                folder: names
                    .names(&one.seen.folder)
                    .iter()
                    .map(|name| name.text().to_owned())
                    .collect(),
                worktree_id,
                started_at: one
                    .seen
                    .started_at
                    .and_then(|start| Moment::at_epoch_ms(start.saturating_mul(1_000))),
                ended: ended(one.seen.last_seen_ms, one.missed_ms)?,
            })
        });
        told.collect()
    }
}

fn text(name: Option<&PlainText>) -> Option<String> {
    name.map(|name| name.text().to_owned())
}

fn ended(last_seen_ms: i64, missed_ms: i64) -> Option<ServerEnd> {
    let missed_at = Moment::at_epoch_ms(missed_ms)?;
    let apart = missed_ms.saturating_sub(last_seen_ms);
    // Under none where the clock was set back meanwhile: then the later look is all there is to tell.
    if u128::try_from(apart).map_or(true, |apart| apart <= ONE_MOMENT.as_millis()) {
        return Some(ServerEnd::At { at: missed_at });
    }
    Some(ServerEnd::Between {
        last_seen_at: Moment::at_epoch_ms(last_seen_ms)?,
        missed_at,
    })
}

/// Every server with a folder that a person or an agent started; `None` when no process told its ports.
/// O(processes × ancestor chain + listeners²).
fn listening(load: &Load, home: Option<&Path>, at_ms: i64) -> Option<HashMap<ProcessKey, Seen>> {
    let by_pid = load.table.listing.by_pid();
    let of_nobody = Asked {
        worktrees: &[],
        home,
        session_pids: &[],
        step_starts_ms: None,
    };
    let observed = observed(load, &by_pid, of_nobody);
    let names = FolderNames {
        worktrees: &[],
        home,
    };
    let facts = ServerFacts {
        load,
        names: &names,
        is_told_from_worktrees: false,
    };
    let servers = servers(&observed, &by_pid)?;
    let seen = servers.iter().filter_map(|server| {
        let folder = server.folder(load)?.to_path_buf();
        let row = port_rows(slice::from_ref(server), &facts, |_| false).pop()?;
        let process = load.table.listing.births.get(&server.pid())?.key;
        let seen = Seen {
            runtime: match row.tool {
                ToolGroup::Node if row.name.is_none() => Some(ServerRuntime::Node),
                ToolGroup::Python if row.name.is_none() => Some(ServerRuntime::Python),
                _ => None,
            },
            ports: row.ports,
            name: row.name,
            script: row.script,
            folder,
            started_at: row.started_at,
            last_seen_ms: at_ms,
        };
        row.is_server.then_some((process, seen))
    });
    Some(seen.collect())
}
