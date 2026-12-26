use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Text, wire};
use uuid::Uuid;

use crate::compositions::task_asks::reads::Reads;

const LONGEST_ID: usize = 64;

pub(crate) struct TaskEarlierTalk;

/// As the list of started work has it.
#[wire(input)]
pub(crate) struct TaskEarlierTalkInput {
    task: Text<LONGEST_ID>,
}

#[wire(output)]
pub(crate) struct TaskEarlierTalkOutput {
    /// Under which `task_talk` tells it, a name that no terminal has. `None` where its program keeps it no more,
    /// or nothing was said yet.
    terminal: Option<String>,
}

impl Operation for TaskEarlierTalk {
    const NAME: &'static str = "task_earlier_talk";
    const SUMMARY: &'static str = "Where the conversation of a task without an agent is told, read from its program's own file.";
}

impl Fetch for TaskEarlierTalk {
    const DEADLINE: Duration = Duration::from_secs(15);
    type Input = TaskEarlierTalkInput;
    type Output = TaskEarlierTalkOutput;
    type Failure = Infallible;
}

impl Fetches<TaskEarlierTalk> for Reads {
    fn fetch(
        &self,
        input: TaskEarlierTalkInput,
        _: &Budget,
    ) -> Result<TaskEarlierTalkOutput, Halt<Infallible>> {
        let task = Uuid::parse_str(input.task.as_str()).ok();
        let terminal = task.and_then(|task| self.earlier_of_task(task));
        Ok(TaskEarlierTalkOutput { terminal })
    }
}
