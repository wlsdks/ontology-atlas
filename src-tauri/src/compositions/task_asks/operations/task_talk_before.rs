use atlas_contract::{
    Answers, FailureClass, FailureCode, Operation, Query, Text, lists_codes, wire,
};
use turn_engine::talk::EarlierLines;
use uuid::Uuid;

use crate::compositions::task_asks::reads::Reads;

const LONGEST_ID: usize = 64;
/// As its agent named it.
const LONGEST_LINE: usize = 512;

pub(crate) struct TaskTalkBefore;

#[wire(input)]
pub(crate) struct TaskTalkBeforeInput {
    task: Text<LONGEST_ID>,
    /// The id of the first line the reader has.
    line: Text<LONGEST_LINE>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TaskTalkBeforeFailure {
    /// The conversation or that line of it is held no more.
    NotHeld,
}

#[lists_codes]
impl FailureCode for TaskTalkBeforeFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotHeld => "task-talk-before-not-held",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotHeld => FailureClass::Changed,
        }
    }
}

impl Operation for TaskTalkBefore {
    const NAME: &'static str = "task_talk_before";
    const SUMMARY: &'static str =
        "The lines of a task's conversation before one, the newest of them.";
}

impl Query for TaskTalkBefore {
    const NEVER_WAITS: &'static str = "it reads a part of one conversation in memory";
    type Input = TaskTalkBeforeInput;
    type Output = EarlierLines;
    type Failure = TaskTalkBeforeFailure;
}

impl Answers<TaskTalkBefore> for Reads {
    fn answer(&self, input: TaskTalkBeforeInput) -> Result<EarlierLines, TaskTalkBeforeFailure> {
        let task = Uuid::parse_str(input.task.as_str()).ok();
        let line = input.line.as_str();
        task.and_then(|task| self.talks.of(task, |talk| talk.view().before(line)))
            .ok_or(TaskTalkBeforeFailure::NotHeld)
    }
}
