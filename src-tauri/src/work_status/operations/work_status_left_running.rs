use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, wire};

use crate::work_status::running::Running;

/// Asked before the page ends an agent, which ends what the agent started. The end waits for the
/// answer while the folder's next agent may already work, so the wait is short.
pub(crate) struct WorkStatusLeftRunning;

#[wire(input)]
pub(crate) struct WorkStatusLeftRunningInput {
    pub(crate) agent_pid: u32,
}

impl Operation for WorkStatusLeftRunning {
    const NAME: &'static str = "work_status_left_running";
    const SUMMARY: &'static str = "Whether a command started by the agent of an Atlas conversation still runs, or null where the running programs cannot be told.";
}

impl Fetch for WorkStatusLeftRunning {
    const DEADLINE: Duration = Duration::from_secs(1);
    type Input = WorkStatusLeftRunningInput;
    type Output = Option<bool>;
    type Failure = Infallible;
}

impl Fetches<WorkStatusLeftRunning> for Running {
    fn fetch(
        &self,
        input: WorkStatusLeftRunningInput,
        budget: &Budget,
    ) -> Result<Option<bool>, Halt<Infallible>> {
        Ok(self.left_running(input.agent_pid, budget)?)
    }
}
