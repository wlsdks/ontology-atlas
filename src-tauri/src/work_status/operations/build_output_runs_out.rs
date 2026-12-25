use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, ByteSize, Fetch, Fetches, Halt, Operation, wire};

use crate::work_status::running::Running;

pub(crate) struct BuildOutputRunsOut;

#[wire(input)]
pub(crate) struct BuildOutputRunsOutInput {}

/// For a notice on whatever screen is open: it names no repository.
#[wire(output)]
pub(crate) struct RunsOut {
    /// Free now on the fullest disk where a rule has nothing left to clear; `null` while there is none.
    pub(crate) free_bytes: Option<ByteSize>,
}

impl Operation for BuildOutputRunsOut {
    const NAME: &'static str = "build_output_runs_out";
    const SUMMARY: &'static str = "Whether a disk runs out although Atlas clears build output by itself.";
}

impl Fetch for BuildOutputRunsOut {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = BuildOutputRunsOutInput;
    type Output = RunsOut;
    type Failure = Infallible;
}

impl Fetches<BuildOutputRunsOut> for Running {
    fn fetch(&self, _: BuildOutputRunsOutInput, _: &Budget) -> Result<RunsOut, Halt<Infallible>> {
        Ok(RunsOut {
            free_bytes: self.build_output.runs_out(),
        })
    }
}
