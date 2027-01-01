//! The programs running outside every session, by the app they belong to, else by name.

#[cfg(test)]
mod tests;

use std::collections::HashMap;

use serde::Serialize;

use super::agents_elsewhere::AgentElsewhere;
use super::attribute::add_cpu;
use super::holder::Holder;
use super::weights::Whole;
use super::{Observed, rounded};
use agents_at_work::plain_text::PlainText;
use machine_facts::{Program, Runtime};

pub(crate) const MAX_PROGRAMS: usize = 40;
const NAME_MAX_CHARS: usize = 40;
const APP_MAX_CHARS: usize = 255;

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
    /// The bundle identifier of the app it belongs to; none for a program that is no app's.
    pub(crate) app: Option<PlainText>,
    /// What it is in plain words, of a program whose own name says little; none for any other.
    pub(crate) plain: Option<PlainKind>,
    #[serde(flatten)]
    pub(crate) sum: ProgramSum,
}

/// The programs without a line of their own, as one sum.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct RestOfPrograms {
    /// How many programs; `count` is of their processes.
    pub(crate) programs: u32,
    #[serde(flatten)]
    pub(crate) sum: ProgramSum,
}

/// What runs outside the sessions the page sent. An agent of this repository that is not among them
/// is left out.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct OutsidePrograms {
    /// Largest share of the cores or the memory first, at most 40.
    pub(crate) programs: Vec<OutsideProgram>,
    /// Those past 40 as one sum; none when none.
    pub(crate) rest: Option<RestOfPrograms>,
    /// Largest memory first, at most 20.
    pub(crate) agents: Vec<AgentElsewhere>,
}

pub(super) fn shown_name(name: &str) -> Option<PlainText> {
    PlainText::line(name, NAME_MAX_CHARS)
}

/// As the app writes it, or none at all: a name cut short would be another app's.
pub(super) fn shown_app(program: &Program) -> Option<PlainText> {
    let identifier = program.app.as_deref()?;
    PlainText::line(identifier, APP_MAX_CHARS).filter(|shown| shown.text() == identifier)
}

/// What a program without an app is to a person who does not know its name. A closed list: every other
/// program goes by its own name.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) enum PlainKind {
    /// Commands typed into a terminal.
    Terminal,
    /// A web page an app shows.
    WebPage,
    Node,
    Python,
    Rust,
}

impl PlainKind {
    fn of(program: &Program) -> Option<Self> {
        if program.app.is_some() {
            return None;
        }
        match program.name.as_str() {
            "bash" | "zsh" | "sh" | "fish" => Some(Self::Terminal),
            helper if helper.starts_with("com.apple.WebKit.") => Some(Self::WebPage),
            "cargo" | "rustc" => Some(Self::Rust),
            name => match Runtime::named(name)? {
                Runtime::Node => Some(Self::Node),
                Runtime::Python => Some(Self::Python),
            },
        }
    }
}

/// What makes programs one row: the app they belong to, else the plain word they go by, else their name.
#[derive(PartialEq, Eq, Hash)]
enum Kin<'a> {
    App(&'a str),
    Plain(PlainKind),
    Named(&'a str),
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
    whole: Whole,
) -> Option<OutsidePrograms> {
    let mut sums: HashMap<Kin<'_>, (&Program, ProgramSum)> = HashMap::new();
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
        let kin = match (&program.app, PlainKind::of(program)) {
            (Some(app), _) => Kin::App(app),
            (None, Some(plain)) => Kin::Plain(plain),
            (None, None) => Kin::Named(&program.name),
        };
        sums.entry(kin)
            .and_modify(|(_, sum)| *sum = sum.plus(one))
            .or_insert((program, one));
    }
    if sums.is_empty() && agents.is_empty() {
        return None;
    }
    let mut largest_first: Vec<(&Program, ProgramSum)> = sums.into_values().collect();
    largest_first.sort_by(|(a_program, a), (b_program, b)| {
        whole
            .heaviest_first((a.cpu_cores, a.memory_bytes), (b.cpu_cores, b.memory_bytes))
            .then_with(|| a_program.name.cmp(&b_program.name))
            .then_with(|| a_program.app.cmp(&b_program.app))
    });
    let past = largest_first.split_off(largest_first.len().min(MAX_PROGRAMS));
    let programs_past = u32::try_from(past.len()).unwrap_or(u32::MAX);
    let sums = past.into_iter().map(|(_, sum)| sum);
    let rest = sums.reduce(ProgramSum::plus).map(|sum| RestOfPrograms {
        programs: programs_past,
        sum: sum.rounded(),
    });
    let programs = largest_first
        .into_iter()
        .filter_map(|(program, sum)| {
            Some(OutsideProgram {
                name: shown_name(&program.name)?,
                app: shown_app(program),
                plain: PlainKind::of(program),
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
