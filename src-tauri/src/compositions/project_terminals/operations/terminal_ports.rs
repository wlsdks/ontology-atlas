use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, List, Operation, Text, wire};
use started_work::StartedWork;

const LONGEST_ID: usize = 64;
const MOST_TERMINALS: usize = 64;

pub(crate) struct TerminalPorts;

#[wire(input)]
pub(crate) struct TerminalPortsInput {
    terminals: List<Text<LONGEST_ID>, MOST_TERMINALS>,
}

#[wire(output)]
pub(crate) struct TerminalPortsOutput {
    /// Ascending, each once. Empty where the system does not say.
    ports: Vec<u16>,
}

impl Operation for TerminalPorts {
    const NAME: &'static str = "terminal_ports";
    const SUMMARY: &'static str =
        "The ports of this computer that the programs of some terminals listen on.";
}

impl Fetch for TerminalPorts {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = TerminalPortsInput;
    type Output = TerminalPortsOutput;
    type Failure = Infallible;
}

impl Fetches<TerminalPorts> for StartedWork {
    fn fetch(
        &self,
        input: TerminalPortsInput,
        _: &Budget,
    ) -> Result<TerminalPortsOutput, Halt<Infallible>> {
        let terminals = input.terminals.as_slice().iter().map(Text::as_str);
        Ok(TerminalPortsOutput {
            ports: self.ports_served_in(terminals),
        })
    }
}

#[cfg(test)]
#[cfg(unix)]
#[path = "terminal_ports_tests.rs"]
mod tests;
