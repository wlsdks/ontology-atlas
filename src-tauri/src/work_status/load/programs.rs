//! The programs running outside every session, by name.

#[cfg(test)]
mod tests;

use std::collections::HashMap;
use std::path::Path;

use serde::Serialize;

use super::attribute::add_cpu;
use super::holder::Holder;
use super::{Observed, rounded};
use crate::work_status::agent_sessions::plain_text::PlainText;

pub(crate) const MAX_PROGRAMS: usize = 40;
const NAME_MAX_CHARS: usize = 40;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProgramSum {
    pub(crate) count: u32,
    pub(crate) cpu_cores: Option<f64>,
    pub(crate) memory_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct OutsideProgram {
    pub(crate) name: PlainText,
    #[serde(flatten)]
    pub(crate) sum: ProgramSum,
}

/// A program under an agent program the page did not send is left out.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct OutsidePrograms {
    /// Largest memory first, at most 40.
    pub(crate) programs: Vec<OutsideProgram>,
    /// Those past 40 as one sum; none when none.
    pub(crate) rest: Option<ProgramSum>,
}

/// The name of the outermost application `executable` lies in, else of the file itself.
pub(super) fn program_name(executable: &Path) -> Option<String> {
    executable
        .components()
        .find_map(|part| part.as_os_str().to_str()?.strip_suffix(".app"))
        .or_else(|| executable.file_name()?.to_str())
        .map(str::to_string)
}

/// Whether an app brought `executable` along. Python for macOS is itself packed as an app.
pub(super) fn is_an_apps_own(executable: &Path) -> bool {
    executable
        .components()
        .rev()
        .find_map(|part| part.as_os_str().to_str()?.strip_suffix(".app"))
        .is_some_and(|innermost| innermost != "Python")
}

/// Whether `executable` is part of macOS itself; the person's own disk also has a path under
/// `/System`.
pub(super) fn is_macos_own(executable: &Path) -> bool {
    (executable.starts_with("/System") && !executable.starts_with("/System/Volumes/Data"))
        || executable.starts_with("/usr/libexec")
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

/// `None` when macOS named no program outside. O(processes + programs × log programs).
pub(super) fn outside_programs(observed: &[Observed<'_>]) -> Option<OutsidePrograms> {
    let mut sums: HashMap<&str, ProgramSum> = HashMap::new();
    let outside = observed
        .iter()
        .filter(|process| process.holder == Holder::Outside);
    for process in outside {
        let (Some(name), Some(usage)) = (process.name.as_deref(), process.usage) else {
            continue;
        };
        let one = ProgramSum {
            count: 1,
            cpu_cores: process.cpu_cores,
            memory_bytes: usage.memory_bytes,
        };
        sums.entry(name)
            .and_modify(|sum| *sum = sum.plus(one))
            .or_insert(one);
    }
    if sums.is_empty() {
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
    Some(OutsidePrograms { programs, rest })
}
