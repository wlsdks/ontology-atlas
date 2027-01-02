//! The commands an agent started and that still run: what each spends, and whether it waits its turn.
//!
//! A lock program starts what it was given once the lock is its own, so one with nothing below it still
//! waits. Nothing else is taken for waiting: what a command was given is never read here, nor which files it
//! holds open, so one that waits in another way is told only by the cores it does not use.

#[cfg(test)]
mod tests;

use std::collections::HashMap;

use machine_facts::{Load, ProcessFacts, self_and_ancestors};
use serde::Serialize;

use super::attribute::add_cpu;
use super::rounded;

/// The kernel's name of the lock program macOS brings.
const LOCK_PROGRAM: &str = "lockf";
/// The newest of one session; an agent runs far fewer at a time.
const MOST_COMMANDS: usize = 16;

/// One command of a session with everything below it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct CommandLoad {
    /// In whole seconds, as the system tells it.
    pub(crate) started_at_ms: i64,
    pub(crate) memory_bytes: u64,
    pub(crate) cpu_cores: Option<f64>,
    /// `null` for a command without a lock.
    pub(crate) turn: Option<Turn>,
}

/// A command that runs behind a lock others take too.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct Turn {
    pub(crate) waited_from_ms: i64,
    /// When the lock became its own; `null` while it waits.
    pub(crate) came_at_ms: Option<i64>,
}

/// The commands of session `pid`, the oldest first. O(processes × ancestor chain).
pub(super) fn commands_of(
    load: &Load,
    by_pid: &HashMap<u32, &ProcessFacts>,
    pid: u32,
) -> Vec<CommandLoad> {
    let Some(birth) = load.table.listing.births.get(&pid) else {
        return vec![];
    };
    let mut led: HashMap<u32, Led> = load
        .table
        .commands_of(birth.key)
        .filter_map(|command| Some((command.pid, Led::new(command.started_at?))))
        .collect();
    for process in &load.processes {
        let Some(fact) = by_pid.get(&process.pid) else {
            continue;
        };
        let leader = self_and_ancestors(fact, by_pid).find(|above| led.contains_key(&above.pid));
        let Some(led) = leader.and_then(|leader| led.get_mut(&leader.pid)) else {
            continue;
        };
        led.memory_bytes += process.memory_bytes.unwrap_or_default();
        led.cpu_cores = add_cpu(led.cpu_cores, process.cores);
        let above = by_pid.get(&fact.parent);
        if let Some(lock) = above.filter(|above| above.name == LOCK_PROGRAM) {
            led.takes(lock.started_at, fact.started_at);
        } else if fact.name == LOCK_PROGRAM {
            led.asks(fact.started_at);
        }
    }
    let mut commands: Vec<CommandLoad> = led.into_values().map(Led::told).collect();
    commands.sort_by_key(|command| command.started_at_ms);
    let too_many = commands.len().saturating_sub(MOST_COMMANDS);
    commands.drain(..too_many);
    commands
}

/// A command while its processes are gone through; its moments in seconds.
struct Led {
    started_at: i64,
    memory_bytes: u64,
    cpu_cores: Option<f64>,
    waited_from: Option<i64>,
    came_at: Option<i64>,
}

impl Led {
    const fn new(started_at: i64) -> Self {
        Self {
            started_at,
            memory_bytes: 0,
            cpu_cores: None,
            waited_from: None,
            came_at: None,
        }
    }

    /// One may wait for several locks at once, of which the first that comes free is enough.
    fn asks(&mut self, at: Option<i64>) {
        self.waited_from = earliest(self.waited_from, at);
    }

    fn takes(&mut self, asked_at: Option<i64>, at: Option<i64>) {
        self.asks(asked_at);
        self.came_at = earliest(self.came_at, at);
    }

    fn told(self) -> CommandLoad {
        let in_ms = |seconds: i64| seconds.saturating_mul(1000);
        CommandLoad {
            started_at_ms: in_ms(self.started_at),
            memory_bytes: self.memory_bytes,
            cpu_cores: self.cpu_cores.map(rounded),
            turn: self.waited_from.map(|from| Turn {
                waited_from_ms: in_ms(from),
                came_at_ms: self.came_at.map(in_ms),
            }),
        }
    }
}

fn earliest(one: Option<i64>, other: Option<i64>) -> Option<i64> {
    match (one, other) {
        (Some(one), Some(other)) => Some(one.min(other)),
        (one, other) => one.or(other),
    }
}
