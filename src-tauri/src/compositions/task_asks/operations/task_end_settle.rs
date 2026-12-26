use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};
use started_work::{NotSettled, Settled};
use uuid::Uuid;

use crate::compositions::task_asks::reads::Reads;

const LONGEST_ID: usize = 64;

pub(crate) struct TaskEndSettle;

#[wire(input)]
pub(crate) struct TaskEndSettleInput {
    /// The id the task has in the list of started work.
    task: Text<LONGEST_ID>,
    /// The end the person saw. One that came since is not settled with it.
    end: Text<LONGEST_ID>,
    settled: SettledAs,
}

#[wire(input)]
#[derive(Clone, Copy)]
pub(crate) enum SettledAs {
    Read,
    /// It is told as put away from now on, which also says that it was read.
    PutAway,
}

pub(crate) struct TaskEndSettleTarget {
    task: Uuid,
    end: Uuid,
    settled: SettledAs,
}

#[derive(PartialEq)]
pub(crate) struct EndSeen {
    end: Uuid,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TaskEndSettleFailure {
    /// The task is off the list, or something later came of it.
    NoSuchEnd,
    /// The disk did not take it, and nothing changed.
    NotSaved,
}

#[lists_codes]
impl FailureCode for TaskEndSettleFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NoSuchEnd => "task-end-settle-no-such-end",
            Self::NotSaved => "task-end-settle-not-saved",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NoSuchEnd => FailureClass::Changed,
            Self::NotSaved => FailureClass::Outside,
        }
    }
}

impl Operation for TaskEndSettle {
    const NAME: &'static str = "task_end_settle";
    const SUMMARY: &'static str = "Notes that the person read what came of a task, or put it away.";
}

impl Act for TaskEndSettle {
    type Input = TaskEndSettleInput;
    type Shown = ();
    type Did = ();
    type Failure = TaskEndSettleFailure;
}

impl SettledAs {
    const fn word(self) -> &'static str {
        match self {
            Self::Read => "read",
            Self::PutAway => "put-away",
        }
    }
}

impl From<SettledAs> for Settled {
    fn from(settled: SettledAs) -> Self {
        match settled {
            SettledAs::Read => Self::Read,
            SettledAs::PutAway => Self::PutAway,
        }
    }
}

impl From<NotSettled> for TaskEndSettleFailure {
    fn from(why: NotSettled) -> Self {
        match why {
            NotSettled::NoSuchEnd => Self::NoSuchEnd,
            NotSettled::NotSaved => Self::NotSaved,
        }
    }
}

impl Performs<TaskEndSettle> for Reads {
    type Target = TaskEndSettleTarget;
    type Seen = EndSeen;

    fn offer(&self, input: TaskEndSettleInput, _: &Budget) -> OfferOf<TaskEndSettle, Self> {
        let id = |text: &Text<LONGEST_ID>| {
            let id = Uuid::parse_str(text.as_str());
            id.map_err(|_| Halt::Refused(TaskEndSettleFailure::NoSuchEnd))
        };
        let target = TaskEndSettleTarget {
            task: id(&input.task)?,
            end: id(&input.end)?,
            settled: input.settled,
        };
        let seen = Performs::<TaskEndSettle>::look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, target: &TaskEndSettleTarget) -> Result<EndSeen, TaskEndSettleFailure> {
        let stands = self.work.standing_end(target.task);
        let end = stands.filter(|end| *end == target.end);
        let end = end.ok_or(TaskEndSettleFailure::NoSuchEnd)?;
        Ok(EndSeen { end })
    }

    fn recorded(target: &TaskEndSettleTarget, _: &EndSeen) -> Record {
        let task = target.task.to_string();
        let record = Record::default().name("task", &task);
        record.name("settled", target.settled.word())
    }

    fn perform(
        &self,
        cleared: Cleared<'_, TaskEndSettleTarget, EndSeen>,
    ) -> Became<(), TaskEndSettleFailure> {
        let target = cleared.target();
        match self
            .work
            .settle(target.task, target.end, target.settled.into())
        {
            Ok(()) => Became::Done(()),
            Err(why) => Became::NotDone(why.into()),
        }
    }
}
