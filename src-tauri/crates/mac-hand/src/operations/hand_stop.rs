use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};

use crate::Desk;
use crate::state::AppId;

pub(crate) struct HandStop;

#[wire(input)]
pub(crate) struct HandStopInput {
    conversation: Text<64>,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct HandStopped {
    /// The act that was already on its way, by the part it went to.
    pub(crate) sent: Option<String>,
}

pub(crate) struct WorkToStop(String);

/// The app the conversation works in.
#[derive(PartialEq)]
pub(crate) struct WorkSeen(AppId);

impl WorkSeen {
    pub(super) fn recorded(&self) -> Record {
        Record::default().name("app", self.0.as_str())
    }
}

pub(super) fn work_seen(desk: &Desk, conversation: &str) -> Result<WorkSeen, NotAtWork> {
    let at_work = desk.at_work().of(conversation).ok_or(NotAtWork::Nothing)?;
    Ok(WorkSeen(at_work.app.id.clone()))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum NotAtWork {
    Nothing,
}

#[lists_codes]
impl FailureCode for NotAtWork {
    fn code(&self) -> &'static str {
        match self {
            Self::Nothing => "hand-not-at-work",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Nothing => FailureClass::Changed,
        }
    }
}

impl Operation for HandStop {
    const NAME: &'static str = "hand_stop";
    const SUMMARY: &'static str = "Lets no further act of a conversation start in any app.";
}

impl Act for HandStop {
    type Input = HandStopInput;
    type Shown = ();
    type Did = HandStopped;
    type Failure = NotAtWork;
}

impl Performs<HandStop> for Desk {
    type Target = WorkToStop;
    type Seen = WorkSeen;

    fn offer(&self, input: HandStopInput, _: &Budget) -> OfferOf<HandStop, Self> {
        let target = WorkToStop(input.conversation.as_str().to_owned());
        let seen = Performs::<HandStop>::look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, target: &WorkToStop) -> Result<WorkSeen, NotAtWork> {
        work_seen(self, &target.0)
    }

    fn recorded(_: &WorkToStop, seen: &WorkSeen) -> Record {
        seen.recorded()
    }

    /// Nothing is under way yet.
    fn perform(&self, _: Cleared<'_, WorkToStop, WorkSeen>) -> Became<HandStopped, NotAtWork> {
        Became::NotDone(NotAtWork::Nothing)
    }
}
