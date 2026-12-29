use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use started_work::StartedWork;

const LONGEST_ID: usize = 64;

pub(crate) struct TerminalAwaitsLine;

#[wire(input)]
pub(crate) struct TerminalAwaitsLineInput {
    terminal: Text<LONGEST_ID>,
}

#[wire(output)]
pub(crate) struct TerminalAwaitsLineOutput {
    /// Null where the system does not say, as on Windows.
    awaits: Option<bool>,
}

impl Operation for TerminalAwaitsLine {
    const NAME: &'static str = "terminal_awaits_line";
    const SUMMARY: &'static str =
        "Whether the shell of a terminal edits its line now, so that a line can be typed there.";
}

impl Fetch for TerminalAwaitsLine {
    const DEADLINE: Duration = Duration::from_secs(2);
    type Input = TerminalAwaitsLineInput;
    type Output = TerminalAwaitsLineOutput;
    type Failure = Infallible;

    fn subject(input: &TerminalAwaitsLineInput) -> Option<Subject> {
        Some(Subject::of(input.terminal.as_str()))
    }
}

impl Fetches<TerminalAwaitsLine> for StartedWork {
    fn fetch(
        &self,
        input: TerminalAwaitsLineInput,
        _: &Budget,
    ) -> Result<TerminalAwaitsLineOutput, Halt<Infallible>> {
        Ok(TerminalAwaitsLineOutput {
            awaits: self.awaits_a_line(input.terminal.as_str()),
        })
    }
}

#[cfg(test)]
#[cfg(unix)]
#[path = "terminal_awaits_line_tests.rs"]
mod tests;
