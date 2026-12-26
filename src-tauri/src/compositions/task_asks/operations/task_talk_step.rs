use atlas_contract::{
    Answers, FailureClass, FailureCode, Operation, Query, Text, lists_codes, wire,
};
use turn_engine::talk::KeptDetail;

use super::task_talk::TaskTalkInput;
use crate::compositions::task_asks::reads::Reads;

/// As its agent named it.
const LONGEST_LINE: usize = 512;

pub(crate) struct TaskTalkStep;

#[wire(input)]
pub(crate) struct TaskTalkStepInput {
    of: TaskTalkInput,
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
        let of = input.of.of();
        let step = input.step.as_str();
        of.and_then(|of| self.talks.of(&of, |talk| talk.detail(step).cloned()))
            .ok_or(TaskTalkStepFailure::NotHeld)
    }
}
