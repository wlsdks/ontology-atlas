//! Who weighs most: every holder of one reading by its larger share of the cores or of the memory.
//!
//! It is told with the reading, so that a page and an agent that asks name the same one.

#[cfg(test)]
mod tests;

use std::cmp::Ordering;
use std::collections::BTreeMap;

use agents_at_work::agent_tool::AgentTool;
use agents_at_work::plain_text::PlainText;
use machine_calls::resources::ComputerUse;
use serde::Serialize;

use super::agents_elsewhere::AgentElsewhere;
use super::attribute::SessionLoad;
use super::programs::{OutsideProgram, OutsidePrograms};

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum WeighedHolder {
    Session {
        pid: u32,
    },
    /// The agents of one tool in one folder, as in `agents`.
    Agent {
        tool: AgentTool,
        folder: Vec<PlainText>,
    },
    /// As in `programs`.
    Program {
        name: PlainText,
        app: Option<PlainText>,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct Weight {
    pub(crate) who: WeighedHolder,
    /// 0 to 1: of all cores or of all memory, whichever is more.
    pub(crate) share: f64,
}

/// All a computer has to share out.
#[derive(Clone, Copy)]
pub(super) struct Whole {
    pub(super) cores: u32,
    pub(super) memory_bytes: u64,
}

impl Whole {
    pub(super) fn of(computer: &ComputerUse) -> Self {
        Self {
            cores: computer.cpu.core_count,
            memory_bytes: computer.memory.total_bytes,
        }
    }

    #[expect(
        clippy::cast_precision_loss,
        reason = "a share is told to four decimals"
    )]
    pub(super) fn share(self, cores: Option<f64>, memory_bytes: u64) -> f64 {
        let of_cores = cores.unwrap_or_default() / f64::from(self.cores.max(1));
        let of_memory = memory_bytes as f64 / self.memory_bytes.max(1) as f64;
        of_cores.max(of_memory)
    }

    /// The heaviest first; equal shares stay as they were.
    pub(super) fn heaviest_first(self, a: (Option<f64>, u64), b: (Option<f64>, u64)) -> Ordering {
        self.share(b.0, b.1).total_cmp(&self.share(a.0, a.1))
    }

    pub(super) fn sort_groups(self, load: &mut SessionLoad) {
        load.groups.sort_by(|a, b| {
            self.heaviest_first((a.cpu_cores, a.memory_bytes), (b.cpu_cores, b.memory_bytes))
        });
    }

    /// Every session, agent and program told, the heaviest first.
    pub(super) fn weights(
        self,
        sessions: &BTreeMap<u32, SessionLoad>,
        outside: Option<&OutsidePrograms>,
    ) -> Vec<Weight> {
        let of_sessions = sessions.iter().map(|(pid, load)| {
            let who = WeighedHolder::Session { pid: *pid };
            (who, load.cpu_cores, load.memory_bytes)
        });
        let agents = outside.into_iter().flat_map(|outside| &outside.agents);
        let of_agents = agents.map(|AgentElsewhere { tool, folder, load }| {
            let who = WeighedHolder::Agent {
                tool: *tool,
                folder: folder.clone(),
            };
            (who, load.cpu_cores, load.memory_bytes)
        });
        let programs = outside.into_iter().flat_map(|outside| &outside.programs);
        let of_programs = programs.map(|OutsideProgram { name, app, sum, .. }| {
            let who = WeighedHolder::Program {
                name: name.clone(),
                app: app.clone(),
            };
            (who, sum.cpu_cores, sum.memory_bytes)
        });
        let mut weights: Vec<Weight> = of_sessions
            .chain(of_agents)
            .chain(of_programs)
            .map(|(who, cores, memory_bytes)| Weight {
                who,
                share: (self.share(cores, memory_bytes) * 10_000.0).round() / 10_000.0,
            })
            .collect();
        weights.sort_by(|a, b| b.share.total_cmp(&a.share));
        weights
    }
}
