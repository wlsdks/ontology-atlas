use act_door::{
    Became, Cleared, EffectOf, LineFollows, LineStands, OfferOf, Offered, Performs, Record,
};
use agent_talk::{AnsweredBy, Leave, Order};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, List, Operation, Text, lists_codes, wire,
};
use started_work::Arrived;
use turn_engine::{NotAnswered, Talk};

use crate::compositions::task_asks::reads::Reads;
use crate::compositions::task_asks::talks::Whose;

const LONGEST_ID: usize = 64;
/// What a person writes in one answer.
const LONGEST_WORDS: usize = 20_000;

pub(crate) struct TaskAskAnswer;

#[wire(input)]
pub(crate) struct TaskAskAnswerInput {
    /// As the list of requests has it.
    ask: Text<LONGEST_ID>,
    answer: GivenAnswer,
    answered_by: SaidToAnswer,
}

/// Who answers, as the page says it. That is no proof, and the act log says no more than that.
#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum SaidToAnswer {
    Person,
    /// A setting the person chose before.
    Setting,
    ScreenRule,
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
    ask: String,
    answer: Answer,
    by: SaidToAnswer,
}

enum Answer {
    Allow(Leave),
    Refuse { reason: String },
}

/// What is asked under one id never changes, so a request that still waits is the one that was shown.
#[derive(PartialEq)]
pub(crate) struct TaskAskAnswerSeen {
    whose: Whose,
    kind: &'static str,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TaskAskAnswerFailure {
    NotWaiting,
    DoesNotFit,
    /// The disk had no room for the line of a leave.
    NotNoted,
}

#[lists_codes]
impl FailureCode for TaskAskAnswerFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotWaiting => "task-ask-not-waiting",
            Self::DoesNotFit => "task-ask-answer-does-not-fit",
            Self::NotNoted => "task-ask-leave-not-noted",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotWaiting => FailureClass::Changed,
            Self::DoesNotFit => FailureClass::Invalid,
            Self::NotNoted => FailureClass::Outside,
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

impl SaidToAnswer {
    const fn word(self) -> &'static str {
        match self {
            Self::Person => "person",
            Self::Setting => "setting",
            Self::ScreenRule => "screen-rule",
        }
    }
}

impl From<SaidToAnswer> for AnsweredBy {
    fn from(said: SaidToAnswer) -> Self {
        match said {
            SaidToAnswer::Person => Self::Person,
            SaidToAnswer::Setting => Self::Setting,
            SaidToAnswer::ScreenRule => Self::ScreenRule,
        }
    }
}

impl From<GivenAnswer> for Answer {
    fn from(given: GivenAnswer) -> Self {
        match given {
            GivenAnswer::AllowOnce {} => Self::Allow(Leave::Once),
            GivenAnswer::Refuse { reason } => Self::Refuse {
                reason: reason.as_str().to_owned(),
            },
            GivenAnswer::Choose { picked } => {
                let words = |one: &List<Text<LONGEST_WORDS>, 100>| {
                    let words = one.as_slice().iter();
                    words.map(|word| word.as_str().to_owned()).collect()
                };
                Self::Allow(Leave::Choice {
                    picked: picked.as_slice().iter().map(words).collect(),
                })
            }
        }
    }
}

const fn why_not(answered: NotAnswered) -> TaskAskAnswerFailure {
    match answered {
        NotAnswered::NotWaiting => TaskAskAnswerFailure::NotWaiting,
        NotAnswered::DoesNotFit => TaskAskAnswerFailure::DoesNotFit,
    }
}

type Taken = Result<Order<LineStands>, NotAnswered>;

impl Reads {
    fn carry_out(
        &self,
        target: &TaskAskAnswerTarget,
        take: impl FnOnce(&mut Talk) -> Taken,
    ) -> Became<(), TaskAskAnswerFailure> {
        let taken = self.talks.take(&target.ask, take);
        // The lock of the conversations is free again: the hook may take seconds.
        match taken.unwrap_or(Err(NotAnswered::NotWaiting)) {
            Ok(order) => match self.work.answer_ask(order) {
                Arrived::Sent => Became::Done(()),
                Arrived::NotTaken => Became::NotDone(TaskAskAnswerFailure::NotWaiting),
            },
            Err(why) => Became::NotDone(why_not(why)),
        }
    }

    /// Without its line on the disk a leave has no proof to go with, so only a refusal can go.
    fn refuse_only(
        &self,
        cleared: &Cleared<'_, TaskAskAnswerTarget, TaskAskAnswerSeen, LineFollows>,
    ) -> Became<(), TaskAskAnswerFailure> {
        let target = cleared.target();
        match &target.answer {
            Answer::Refuse { reason } => self.carry_out(target, |talk| {
                talk.refuse(&target.ask, reason.clone(), target.by.into())
            }),
            Answer::Allow(_) => Became::NotDone(TaskAskAnswerFailure::NotNoted),
        }
    }
}

impl Performs<TaskAskAnswer> for Reads {
    type Target = TaskAskAnswerTarget;
    type Seen = TaskAskAnswerSeen;

    /// A refusal lets nothing go, so a full disk does not hold it back.
    const ONLY_TAKES_AWAY: Option<EffectOf<TaskAskAnswer, Self, LineFollows>> =
        Some(|reads, cleared| reads.refuse_only(&cleared));

    fn offer(&self, input: TaskAskAnswerInput, _: &Budget) -> OfferOf<TaskAskAnswer, Self> {
        let target = TaskAskAnswerTarget {
            ask: input.ask.as_str().to_owned(),
            answer: input.answer.into(),
            by: input.answered_by,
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
        let seen = self
            .talks
            .waiting(&target.ask, |of, ask| TaskAskAnswerSeen {
                kind: ask.what.word(),
                whose: of.whose,
            });
        seen.ok_or(TaskAskAnswerFailure::NotWaiting)
    }

    /// Never what was asked, nor the person's words.
    fn recorded(target: &TaskAskAnswerTarget, seen: &TaskAskAnswerSeen) -> Record {
        let answer = match target.answer {
            Answer::Allow(Leave::Once) => "allow",
            Answer::Allow(Leave::Choice { .. }) => "choose",
            Answer::Refuse { .. } => "refuse",
        };
        let record = seen.whose.recorded();
        let record = record.name("asked", seen.kind).name("answer", answer);
        record.name("saidBy", target.by.word())
    }

    fn perform(
        &self,
        cleared: Cleared<'_, TaskAskAnswerTarget, TaskAskAnswerSeen>,
    ) -> Became<(), TaskAskAnswerFailure> {
        let target = cleared.target();
        match &target.answer {
            Answer::Allow(leave) => {
                let noted = cleared.into_line();
                self.carry_out(target, |talk| {
                    talk.let_go(&target.ask, leave.clone(), target.by.into(), noted)
                })
            }
            Answer::Refuse { reason } => self.carry_out(target, |talk| {
                talk.refuse(&target.ask, reason.clone(), target.by.into())
            }),
        }
    }
}

#[cfg(all(test, target_os = "macos"))]
#[path = "task_ask_answer_tests.rs"]
mod tests;
