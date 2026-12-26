use atlas_contract::{
    Answers, FailureClass, FailureCode, Operation, Query, Text, lists_codes, wire,
};
use turn_engine::talk::KeptDetail;
use uuid::Uuid;

use crate::compositions::task_asks::reads::Reads;

const LONGEST_ID: usize = 64;
/// As its agent named it.
const LONGEST_LINE: usize = 512;

pub(crate) struct TaskTalkStep;

#[wire(input)]
pub(crate) struct TaskTalkStepInput {
    task: Text<LONGEST_ID>,
    /// The id of the step's line.
    step: Text<LONGEST_LINE>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TaskTalkStepFailure {
    /// Newer steps took its place, or the conversation is held no more.
    NotHeld,
}

#[lists_codes]
impl FailureCode for TaskTalkStepFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotHeld => "task-talk-step-not-held",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotHeld => FailureClass::Changed,
        }
    }
}

impl Operation for TaskTalkStep {
    const NAME: &'static str = "task_talk_step";
    const SUMMARY: &'static str = "What one step of a task's agent was given and gave back.";
}

impl Query for TaskTalkStep {
    const NEVER_WAITS: &'static str = "it reads one step of a conversation in memory";
    type Input = TaskTalkStepInput;
    type Output = KeptDetail;
    type Failure = TaskTalkStepFailure;
}

impl Answers<TaskTalkStep> for Reads {
    fn answer(&self, input: TaskTalkStepInput) -> Result<KeptDetail, TaskTalkStepFailure> {
        let task = Uuid::parse_str(input.task.as_str()).ok();
        let step = input.step.as_str();
        task.and_then(|task| self.talks.of(task, |talk| talk.detail(step).cloned()))
            .ok_or(TaskTalkStepFailure::NotHeld)
    }
}
