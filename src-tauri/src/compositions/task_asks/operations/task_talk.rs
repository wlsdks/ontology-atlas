use act_door::{Attached, Opens};
use atlas_contract::{FailureClass, FailureCode, Operation, Stream, Text, lists_codes, wire};
use turn_engine::talk::{TalkChange, TalkView};
use uuid::Uuid;

use crate::compositions::task_asks::reads::Reads;

const LONGEST_ID: usize = 64;

pub(crate) struct TaskTalk;

#[wire(input)]
pub(crate) struct TaskTalkInput {
    /// As the list of started work has it.
    task: Text<LONGEST_ID>,
}

/// The newest lines, and how many are held before them.
#[wire(output)]
#[derive(Clone)]
pub(crate) struct TaskTalkSnapshot {
    talk: TalkView,
}

#[wire(output)]
pub(crate) struct TaskTalkItem {
    change: TalkChange,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TaskTalkFailure {
    NoTask,
}

#[lists_codes]
impl FailureCode for TaskTalkFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NoTask => "task-talk-no-task",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NoTask => FailureClass::Changed,
        }
    }
}

pub(crate) fn newest_of(talk: &TalkView) -> TaskTalkSnapshot {
    let mut talk = talk.clone();
    talk.keep_newest();
    TaskTalkSnapshot { talk }
}

impl From<TalkChange> for TaskTalkItem {
    fn from(change: TalkChange) -> Self {
        Self { change }
    }
}

impl Operation for TaskTalk {
    const NAME: &'static str = "task_talk";
    const SUMMARY: &'static str =
        "What the agent of a started task and the person say, as it goes on.";
}

impl Stream for TaskTalk {
    const NEVER_WAITS: &'static str = "it attaches to the one conversation in memory";
    type Input = TaskTalkInput;
    type Snapshot = TaskTalkSnapshot;
    type Item = TaskTalkItem;
    type Failure = TaskTalkFailure;

    fn fold(present: &mut TaskTalkSnapshot, item: TaskTalkItem) {
        present.talk.take(item.change);
        present.talk.keep_newest();
    }
}

impl Opens<TaskTalk> for Reads {
    fn open(&self, input: TaskTalkInput) -> Result<Attached<TaskTalk>, TaskTalkFailure> {
        let task = Uuid::parse_str(input.task.as_str()).ok();
        let task = task.filter(|task| self.work.is_listed(*task));
        let task = task.ok_or(TaskTalkFailure::NoTask)?;
        Ok(self.talks.attach(task))
    }
}

#[cfg(all(test, target_os = "macos"))]
#[path = "task_talk_tests.rs"]
mod tests;
