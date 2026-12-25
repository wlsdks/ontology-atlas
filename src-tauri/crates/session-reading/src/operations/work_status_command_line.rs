use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation};
use serde::Deserialize;

use crate::command_line::{CommandLineRead, read_command};
use agents_at_work::running::Running;

/// Reduced by the one rule the session files' steps use: the lead-in dropped, whole arguments, at
/// most 160 characters shown and 4,096 kept. Nothing is run or kept; a command may be 256 KiB, so it
/// is a fetch though it reads no disk.
pub(crate) struct WorkStatusCommandLine;

#[derive(Deserialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS), ts(optional_fields = nullable))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct WorkStatusCommandLineInput {
    pub(crate) command: String,
}

impl Operation for WorkStatusCommandLine {
    const NAME: &'static str = "work_status_command_line";
    const SUMMARY: &'static str = "A command as a step shows it, with its secrets masked, its kind when that is certain, and the target of an explicit `git push`.";
}

impl Fetch for WorkStatusCommandLine {
    const DEADLINE: Duration = Duration::from_secs(5);
    /// Read from memory, and without it a waiting card has neither Allow nor Deny.
    const ASK_AGAIN: Duration = Duration::from_secs(1);
    type Input = WorkStatusCommandLineInput;
    type Output = CommandLineRead;
    type Failure = Infallible;
}

impl Fetches<WorkStatusCommandLine> for Running {
    fn fetch(
        &self,
        input: WorkStatusCommandLineInput,
        _: &Budget,
    ) -> Result<CommandLineRead, Halt<Infallible>> {
        Ok(read_command(&input.command, None))
    }
}
