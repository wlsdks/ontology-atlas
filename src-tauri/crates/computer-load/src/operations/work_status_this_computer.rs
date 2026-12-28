use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, ByteSize, Fetch, Fetches, Fraction, Halt, Operation, Why, wire};

use crate::load::in_a_line::{InALine, in_a_line};
use crate::this_computer::ThisComputer;

/// The same reading as `work_status_load`, for the bar at the foot of the window: it names no
/// repository, no program and no folder.
pub(crate) struct WorkStatusThisComputer;

#[wire(input)]
pub(crate) struct WorkStatusThisComputerInput {}

#[wire(output)]
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum ComputerInALine {
    Read {
        /// The cores kept busy; `null` until a second reading makes a rate.
        cpu_cores: Option<Fraction>,
        core_count: u32,
        memory_used_bytes: ByteSize,
        memory_total_bytes: ByteSize,
        /// macOS itself says that memory is short.
        is_memory_short: bool,
        /// How many ports are listened on; `null` when macOS told none of them.
        ports: Option<u32>,
    },
    /// Load is switched off.
    Off,
    Unread {
        why: Why,
    },
}

impl Operation for WorkStatusThisComputer {
    const NAME: &'static str = "work_status_this_computer";
    const SUMMARY: &'static str =
        "How busy this Mac's cores and memory are, and how many ports are listened on.";
}

impl Fetch for WorkStatusThisComputer {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = WorkStatusThisComputerInput;
    type Output = ComputerInALine;
    type Failure = Infallible;
}

impl Fetches<WorkStatusThisComputer> for ThisComputer {
    fn fetch(
        &self,
        _: WorkStatusThisComputerInput,
        budget: &Budget,
    ) -> Result<ComputerInALine, Halt<Infallible>> {
        Ok(match in_a_line(&self.running, budget)? {
            InALine::Off => ComputerInALine::Off,
            InALine::Unread(why) => ComputerInALine::Unread { why },
            InALine::Read(line) => ComputerInALine::Read {
                cpu_cores: line.busy_cores.and_then(Fraction::of),
                core_count: line.core_count,
                memory_used_bytes: ByteSize::of(line.memory.used_bytes),
                memory_total_bytes: ByteSize::of(line.memory.total_bytes),
                is_memory_short: line.is_memory_short(),
                ports: line.ports,
            },
        })
    }
}
