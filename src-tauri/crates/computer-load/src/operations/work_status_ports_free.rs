use std::convert::Infallible;
use std::time::Duration;

use agents_at_work::asked_repository::ports::AskedPorts;
use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, wire};
use machine_calls::free_port::{self, PortState};

use crate::this_computer::ThisComputer;

/// The page shows eight, and the one a person typed.
const MOST_ASKED: usize = 9;

/// It binds each port and lets it go at once: a list of who listens tells nothing of the programs of
/// another account.
pub(crate) struct WorkStatusPortsFree;

#[wire(input)]
pub(crate) struct WorkStatusPortsFreeInput {
    /// Those past nine are not tried.
    ports: AskedPorts,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum PortUse {
    Free,
    Taken,
    /// The system lets this account try no port there.
    Unsure,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct PortTried {
    port: u16,
    state: PortUse,
}

impl Operation for WorkStatusPortsFree {
    const NAME: &'static str = "work_status_ports_free";
    const SUMMARY: &'static str = "Whether a server could start on each of a few ports now.";
}

impl Fetch for WorkStatusPortsFree {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = WorkStatusPortsFreeInput;
    type Output = Vec<PortTried>;
    type Failure = Infallible;
}

impl Fetches<WorkStatusPortsFree> for ThisComputer {
    fn fetch(
        &self,
        input: WorkStatusPortsFreeInput,
        _: &Budget,
    ) -> Result<Vec<PortTried>, Halt<Infallible>> {
        let asked = input.ports.as_slice().iter().take(MOST_ASKED);
        let tried = asked.map(|&port| PortTried {
            port,
            state: match free_port::state(port) {
                PortState::Free => PortUse::Free,
                PortState::Taken => PortUse::Taken,
                PortState::Unsure => PortUse::Unsure,
            },
        });
        Ok(tried.collect())
    }
}
