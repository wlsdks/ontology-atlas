use std::time::Duration;

use atlas_contract::{
    Budget, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation, lists_codes, wire,
};
use started_work::WhileClosed;

use crate::compositions::task_asks::reads::Reads;

pub(crate) struct TaskWhileClosed;

#[wire(input)]
pub(crate) struct TaskWhileClosedInput {}

#[wire(output)]
pub(crate) struct TaskWhileClosedOutput {
    /// `None` where no agent went on without Atlas.
    while_closed: Option<WhileClosed>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TaskWhileClosedFailure {}

#[lists_codes]
impl FailureCode for TaskWhileClosedFailure {
    fn code(&self) -> &'static str {
        match *self {}
    }

    fn class(&self) -> FailureClass {
        match *self {}
    }
}

impl Operation for TaskWhileClosed {
    const NAME: &'static str = "task_while_closed";
    const SUMMARY: &'static str =
        "What the agents of the started tasks did while Atlas was closed, as it found them on its return.";
}

impl Fetch for TaskWhileClosed {
    /// The first ask waits until the agents are taken back.
    const DEADLINE: Duration = Duration::from_secs(20);
    type Input = TaskWhileClosedInput;
    type Output = TaskWhileClosedOutput;
    type Failure = TaskWhileClosedFailure;
}

impl Fetches<TaskWhileClosed> for Reads {
    fn fetch(
        &self,
        _: TaskWhileClosedInput,
        _: &Budget,
    ) -> Result<TaskWhileClosedOutput, Halt<TaskWhileClosedFailure>> {
        let while_closed = self.work.while_closed();
        Ok(TaskWhileClosedOutput { while_closed })
    }
}
