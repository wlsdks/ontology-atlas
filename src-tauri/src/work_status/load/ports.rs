//! Which TCP ports this account's programs listen on, and who holds each.

#[cfg(test)]
mod tests;

use std::collections::{BTreeMap, HashMap};

use serde::Serialize;

use super::Observed;
use super::attribute::{ToolGroup, group_for};
use super::holder::Holder;
use super::programs::shown_name;
use crate::work_status::agent_processes::{ProcessFacts, self_and_ancestors};
use crate::work_status::agent_sessions::plain_text::PlainText;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum PortHolder {
    Session { pid: u32 },
    Outside,
}

/// Names one entry of the offers Rust holds, never reused in an app run. The same process and port
/// keep their id from sample to sample; anything else about the process stays in Rust.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ServerStopOffer {
    pub(crate) id: u64,
}

/// One row a port and holder. A port under an agent program the page did not send has no row.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PortRow {
    pub(crate) port: u16,
    pub(crate) holder: PortHolder,
    pub(crate) tool: ToolGroup,
    /// The program's name for an outside holder; `None` for a session's.
    pub(crate) name: Option<PlainText>,
    /// The listening process's own memory; `None` when not read.
    pub(crate) memory_bytes: Option<u64>,
    /// `None`: no Stop for this one.
    pub(crate) stop: Option<ServerStopOffer>,
}

/// Whether process `pid`, listening on `port` under session `session_pid`, may be stopped.
pub(super) struct StopQuestion {
    pub(super) session_pid: u32,
    pub(super) pid: u32,
    pub(super) port: u16,
}

/// One row for each port and session, and for each port and program outside. The row speaks for the
/// topmost of the processes listening there, the only one `offer` is asked about; when none is
/// above all others it speaks for the first listed and has no Stop. `None` when no process told its
/// ports. O(processes + listeners² × ancestor chain) within one port and holder.
pub(super) fn port_rows(
    observed: &[Observed<'_>],
    by_pid: &HashMap<u32, &ProcessFacts>,
    mut offer: impl FnMut(StopQuestion) -> Option<ServerStopOffer>,
) -> Option<Vec<PortRow>> {
    if observed.iter().all(|process| process.ports.is_none()) {
        return None;
    }
    let mut listeners: BTreeMap<(u16, Holder, Option<&str>), Vec<&Observed<'_>>> = BTreeMap::new();
    for process in observed.iter().filter(|process| !is_agents_own(process)) {
        for port in process.ports.iter().flatten() {
            listeners
                .entry((*port, process.holder, process.outside_name.as_deref()))
                .or_default()
                .push(process);
        }
    }
    let rows = listeners
        .into_iter()
        .filter_map(|((port, holder, _), listening)| {
            let topmost = topmost(&listening, by_pid);
            let shown = topmost.or_else(|| listening.first().copied())?;
            let (holder, stop) = match holder {
                Holder::Session(pid) => (
                    PortHolder::Session { pid },
                    topmost.and_then(|process| {
                        offer(StopQuestion {
                            session_pid: pid,
                            pid: process.fact.pid,
                            port,
                        })
                    }),
                ),
                Holder::Outside => (PortHolder::Outside, None),
                Holder::Unsent => return None,
            };
            Some(PortRow {
                port,
                holder,
                tool: group_for(&shown.fact.name, shown.fact.tool),
                name: shown.outside_name.as_deref().and_then(shown_name),
                memory_bytes: shown.usage.map(|usage| usage.memory_bytes),
                stop,
            })
        })
        .collect();
    Some(rows)
}

/// The agent program or the Atlas conversation's adapter itself, not what it runs.
fn is_agents_own(process: &Observed<'_>) -> bool {
    group_for(&process.fact.name, process.fact.tool) == ToolGroup::Agent
        || process.holder == Holder::Session(process.fact.pid)
}

fn topmost<'a, 'b>(
    listening: &[&'a Observed<'b>],
    by_pid: &HashMap<u32, &ProcessFacts>,
) -> Option<&'a Observed<'b>> {
    listening.iter().copied().find(|candidate| {
        listening.iter().all(|other| {
            self_and_ancestors(other.fact, by_pid).any(|above| above.pid == candidate.fact.pid)
        })
    })
}
