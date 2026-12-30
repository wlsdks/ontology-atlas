//! One reading of this computer in a line: its cores, its memory and how many ports are open.

use std::collections::BTreeSet;

use atlas_contract::{Budget, Late, Reading, Why};
use machine_calls::resources::{Memory, Pressure};
use machine_facts::{Known, Load};

use super::{Asked, joined, rounded, source_reading};
use crate::this_computer::ThisComputer;

pub(crate) enum InALine {
    Read(Line),
    /// Load is not switched on.
    Off,
    Unread(Why),
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Line {
    pub(crate) busy_cores: Option<f64>,
    pub(crate) core_count: u32,
    pub(crate) memory: Memory,
    /// Each port once, as the rows of `joined` list them: an agent's own is none of them.
    pub(crate) ports: Option<u32>,
}

impl Line {
    pub(crate) const fn is_memory_short(&self) -> bool {
        matches!(
            self.memory.pressure,
            Some(Pressure::Warning | Pressure::Critical)
        )
    }
}

/// The caller's thread waits, so it is a blocking one.
pub(crate) fn in_a_line(computer: &ThisComputer, budget: &Budget) -> Result<InALine, Late> {
    if source_reading() == Reading::NO_SOURCE {
        return Ok(InALine::Unread(Why::NoSource));
    }
    Ok(match computer.running.load(budget)? {
        None => InALine::Off,
        Some(Known::Yes(load)) => {
            let home = machine_calls::home::home_folder();
            computer.servers_ended().take(&load, home.as_deref());
            InALine::Read(line_of(&load))
        }
        Some(Known::AsOf(_, Why::Late) | Known::Unknown(Why::Late)) => return Err(Late),
        Some(Known::AsOf(_, why) | Known::Unknown(why)) => InALine::Unread(why),
    })
}

/// O(processes × ancestor chain).
fn line_of(load: &Load) -> Line {
    let of_nobody = Asked {
        worktrees: &[],
        home: None,
        session_pids: &[],
        step_starts_ms: None,
    };
    let ports = joined(load, of_nobody).ports.map(|rows| {
        let each: BTreeSet<u16> = rows
            .iter()
            .flat_map(|row| row.ports.iter().copied())
            .collect();
        u32::try_from(each.len()).unwrap_or(u32::MAX)
    });
    Line {
        busy_cores: load.busy_cores.map(rounded),
        core_count: load.computer.cpu.core_count,
        memory: load.computer.memory,
        ports,
    }
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use machine_calls::resources::CpuTicks;

    use super::*;
    use crate::load::fake_mac::{FakeMac, sample};

    fn of_nobody() -> Asked<'static> {
        Asked::new(&[], &[])
    }

    #[test]
    fn a_line_has_each_port_once_and_cores_from_the_second_reading() {
        let mut mac = FakeMac::with_cpu();
        mac.add(40, 1, "node", None, "/repo", 300);
        mac.add(41, 40, "node", None, "/repo", 300);
        mac.add(50, 1, "postgres", None, "/", 300);
        mac.ports.insert(40, vec![5173]);
        mac.ports.insert(41, vec![5174, 5175]);
        mac.ports.insert(50, vec![5432]);
        let began = Instant::now();
        let (_, first) = sample(&mut mac, of_nobody(), None, began).expect("a sample");
        let line = line_of(&first.load);
        assert_eq!((line.busy_cores, line.ports), (None, Some(4)));
        mac.cpu_ticks = Some(CpuTicks {
            busy: [150, 50, 0],
            idle: 900,
            core_count: 18,
        });
        let later = began + Duration::from_secs(1);
        let (_, second) = sample(&mut mac, of_nobody(), Some(&first), later).expect("a sample");
        assert_eq!(line_of(&second.load).busy_cores, Some(9.0));
    }

    #[test]
    fn memory_is_short_only_where_macos_says_so() {
        let (_, only) =
            sample(&mut FakeMac::with_cpu(), of_nobody(), None, Instant::now()).expect("a sample");
        let mut line = line_of(&only.load);
        for (pressure, is_short) in [
            (None, false),
            (Some(Pressure::Normal), false),
            (Some(Pressure::Warning), true),
            (Some(Pressure::Critical), true),
        ] {
            line.memory.pressure = pressure;
            assert_eq!(line.is_memory_short(), is_short, "{pressure:?}");
        }
    }
}
