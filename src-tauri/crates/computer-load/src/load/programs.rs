//! The programs running outside every session, by name.

#[cfg(test)]
mod tests;

use std::collections::HashMap;

use serde::Serialize;

use super::agents_elsewhere::AgentElsewhere;
use super::attribute::add_cpu;
use super::holder::Holder;
use super::{Observed, rounded};
use agents_at_work::plain_text::PlainText;

pub(crate) const MAX_PROGRAMS: usize = 40;
const NAME_MAX_CHARS: usize = 40;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProgramSum {
    pub(crate) count: u32,
    pub(crate) cpu_cores: Option<f64>,
    pub(crate) memory_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct OutsideProgram {
    pub(crate) name: PlainText,
    #[serde(flatten)]
    pub(crate) sum: ProgramSum,
}

/// What runs outside the sessions the page sent. An agent of this repository that is not among them
/// is left out.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct OutsidePrograms {
    /// Largest memory first, at most 40.
    pub(crate) programs: Vec<OutsideProgram>,
    /// Those past 40 as one sum; none when none.
    pub(crate) rest: Option<ProgramSum>,
    /// Largest memory first, at most 20.
    pub(crate) agents: Vec<AgentElsewhere>,
}

pub(super) fn shown_name(name: &str) -> Option<PlainText> {
    PlainText::line(name, NAME_MAX_CHARS)
}

impl ProgramSum {
    fn plus(self, more: Self) -> Self {
        Self {
            count: self.count + more.count,
            cpu_cores: add_cpu(self.cpu_cores, more.cpu_cores),
            memory_bytes: self.memory_bytes + more.memory_bytes,
        }
    }

    fn rounded(self) -> Self {
        Self {
            cpu_cores: self.cpu_cores.map(rounded),
            ..self
        }
    }
}

/// `None` when macOS named no program outside and no agent works elsewhere. O(processes + programs × log programs).
pub(super) fn outside_programs(
    observed: &[Observed<'_>],
    agents: Vec<AgentElsewhere>,
) -> Option<OutsidePrograms> {
    let mut sums: HashMap<&str, ProgramSum> = HashMap::new();
    let outside = observed
        .iter()
        .filter(|process| process.holder == Holder::Outside);
    for process in outside {
        let (Some(program), Some(memory_bytes)) =
            (&process.load.program, process.load.memory_bytes)
        else {
            continue;
        };
        let one = ProgramSum {
            count: 1,
            cpu_cores: process.load.cores,
            memory_bytes,
        };
        sums.entry(&program.name)
            .and_modify(|sum| *sum = sum.plus(one))
            .or_insert(one);
    }
    if sums.is_empty() && agents.is_empty() {
        return None;
    }
    let mut largest_first: Vec<(&str, ProgramSum)> = sums.into_iter().collect();
    largest_first.sort_by(|(a_name, a), (b_name, b)| {
        b.memory_bytes
            .cmp(&a.memory_bytes)
            .then_with(|| a_name.cmp(b_name))
    });
    let rest = largest_first
        .split_off(largest_first.len().min(MAX_PROGRAMS))
        .into_iter()
        .map(|(_, sum)| sum)
        .reduce(ProgramSum::plus)
        .map(ProgramSum::rounded);
    let programs = largest_first
        .into_iter()
        .filter_map(|(name, sum)| {
            Some(OutsideProgram {
                name: shown_name(name)?,
                sum: sum.rounded(),
            })
        })
        .collect();
    Some(OutsidePrograms {
        programs,
        rest,
        agents,
    })
}
