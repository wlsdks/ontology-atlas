use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, List, Operation, Text, lists_codes, wire,
};
use started_work::{Answer, Answered, AskingTask};
use uuid::Uuid;

use crate::compositions::task_asks::reads::Reads;

const LONGEST_ID: usize = 64;
/// What a person writes in one answer.
const LONGEST_WORDS: usize = 20_000;

pub(crate) struct TaskAskAnswer;

#[wire(input)]
pub(crate) struct TaskAskAnswerInput {
    /// As the list of requests has it.
    ask: Text<LONGEST_ID>,
    answer: GivenAnswer,
}

#[wire(input)]
pub(crate) enum GivenAnswer {
    AllowOnce {},
    /// The agent gets the reason word for word.
    Refuse {
        reason: Text<LONGEST_WORDS>,
    },
    /// To each question in its place what was picked, or the person's own words.
    Choose {
        picked: List<List<Text<LONGEST_WORDS>, 100>, 100>,
    },
}

pub(crate) struct TaskAskAnswerTarget {
    ask: Uuid,
    answer: Answer,
}

/// What is asked under one id never changes, so a request that still waits is the one that was shown.
#[derive(PartialEq)]
pub(crate) struct TaskAskAnswerSeen {
    task: AskingTask,
    kind: &'static str,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TaskAskAnswerFailure {
    NotWaiting,
    DoesNotFit,
}

#[lists_codes]
impl FailureCode for TaskAskAnswerFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotWaiting => "task-ask-not-waiting",
            Self::DoesNotFit => "task-ask-answer-does-not-fit",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotWaiting => FailureClass::Changed,
            Self::DoesNotFit => FailureClass::Invalid,
        }
    }
}

impl Operation for TaskAskAnswer {
    const NAME: &'static str = "task_ask_answer";
    const SUMMARY: &'static str = "Answers what the agent of a started task asks, once.";
}

impl Act for TaskAskAnswer {
    type Input = TaskAskAnswerInput;
    /// The person answers the request they see.
    type Shown = ();
    type Did = ();
    type Failure = TaskAskAnswerFailure;
}

impl From<GivenAnswer> for Answer {
    fn from(given: GivenAnswer) -> Self {
        match given {
            GivenAnswer::AllowOnce {} => Self::AllowOnce,
            GivenAnswer::Refuse { reason } => Self::Refuse {
                reason: reason.as_str().to_owned(),
            },
            GivenAnswer::Choose { picked } => {
                let words = |one: &List<Text<LONGEST_WORDS>, 100>| {
                    let words = one.as_slice().iter();
                    words.map(|word| word.as_str().to_owned()).collect()
                };
                Self::Choose {
                    picked: picked.as_slice().iter().map(words).collect(),
                }
            }
        }
    }
}

impl Performs<TaskAskAnswer> for Reads {
    type Target = TaskAskAnswerTarget;
    type Seen = TaskAskAnswerSeen;

    fn offer(&self, input: TaskAskAnswerInput, _: &Budget) -> OfferOf<TaskAskAnswer, Self> {
        let ask = Uuid::parse_str(input.ask.as_str());
        let target = TaskAskAnswerTarget {
            ask: ask.map_err(|_| Halt::Refused(TaskAskAnswerFailure::NotWaiting))?,
            answer: input.answer.into(),
        };
        let seen = Performs::<TaskAskAnswer>::look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(
        &self,
        target: &TaskAskAnswerTarget,
    ) -> Result<TaskAskAnswerSeen, TaskAskAnswerFailure> {
        let mut asks = self.work.asks().into_iter();
        let ask = asks.find(|ask| ask.id.is(target.ask));
        let ask = ask.ok_or(TaskAskAnswerFailure::NotWaiting)?;
        Ok(TaskAskAnswerSeen {
            kind: ask.what.word(),
            task: ask.task,
        })
    }

    /// Never what was asked, nor the person's words.
    fn recorded(target: &TaskAskAnswerTarget, seen: &TaskAskAnswerSeen) -> Record {
        let answer = match target.answer {
            Answer::AllowOnce => "allow",
            Answer::Refuse { .. } => "refuse",
            Answer::Choose { .. } => "choose",
        };
        let record = Record::default().name("task", seen.task.as_str());
        record.name("asked", seen.kind).name("answer", answer)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, TaskAskAnswerTarget, TaskAskAnswerSeen>,
    ) -> Became<(), TaskAskAnswerFailure> {
        let target = cleared.target();
        match self.work.answer_ask(target.ask, &target.answer) {
            Answered::Sent => Became::Done(()),
            Answered::NotWaiting => Became::NotDone(TaskAskAnswerFailure::NotWaiting),
            Answered::DoesNotFit => Became::NotDone(TaskAskAnswerFailure::DoesNotFit),
        }
    }
}

#[cfg(all(test, target_os = "macos"))]
#[path = "task_ask_answer_tests.rs"]
mod tests;
