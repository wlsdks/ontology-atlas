use std::time::Duration;

use atlas_contract::{
    Budget, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation, lists_codes, wire,
};
use started_work::TaskEnd;

use crate::compositions::task_asks::reads::Reads;

pub(crate) struct TaskEnds;

#[wire(input)]
pub(crate) struct TaskEndsInput {}

#[wire(output)]
pub(crate) struct TaskEndsOutput {
    /// Of each task on the list whose agent came to rest at least once, the first started first.
    ends: Vec<TaskEnd>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TaskEndsFailure {
    /// Atlas starts no work on this system.
    NotSupportedHere,
}

#[lists_codes]
impl FailureCode for TaskEndsFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotSupportedHere => "task-ends-not-supported-here",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotSupportedHere => FailureClass::Outside,
        }
    }
}

impl Operation for TaskEnds {
    const NAME: &'static str = "task_ends";
    const SUMMARY: &'static str = "What came of each started task when its agent last came to rest, in the agent's own words.";
}

impl Fetch for TaskEnds {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = TaskEndsInput;
    type Output = TaskEndsOutput;
    type Failure = TaskEndsFailure;
}

impl Fetches<TaskEnds> for Reads {
    fn fetch(&self, _: TaskEndsInput, _: &Budget) -> Result<TaskEndsOutput, Halt<TaskEndsFailure>> {
        let ends = self.work.ends();
        let ends = ends.map_err(|_| Halt::Refused(TaskEndsFailure::NotSupportedHere))?;
        Ok(TaskEndsOutput { ends })
    }
}
