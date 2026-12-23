use std::convert::Infallible;

use atlas_contract::{Fetch, Fetches, Operation};
use serde::Deserialize;

use crate::work_status::command_line::{CommandLineRead, read_command};
use crate::work_status::running::Running;

/// A command reduced by the one rule the session files' steps use: the lead-in dropped, whole
/// arguments, secret-named values masked, at most 160 characters shown and 4,096 kept, its kind
/// when certain, and the target of an explicit `git push`. Nothing is run or kept; a command may be
/// 256 KiB, so it is a fetch though it reads no disk.
pub(crate) struct WorkStatusCommandLine;

#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields = nullable))]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorkStatusCommandLineInput {
    pub(crate) command: String,
}

impl Operation for WorkStatusCommandLine {
    const NAME: &'static str = "work_status_command_line";
}

impl Fetch for WorkStatusCommandLine {
    type Input = WorkStatusCommandLineInput;
    type Output = CommandLineRead;
    type Failure = Infallible;
}

impl Fetches<WorkStatusCommandLine> for Running {
    fn fetch(&self, input: WorkStatusCommandLineInput) -> Result<CommandLineRead, Infallible> {
        Ok(read_command(&input.command, None))
    }
}
