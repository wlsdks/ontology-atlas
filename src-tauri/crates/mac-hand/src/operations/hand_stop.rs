use std::time::Duration;

use act_door::{Became, Cleared, EffectOf, LineFollows, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};

use hand_rules::wire::AskOf;

use crate::at_work::on_its_way;
use crate::state::AppId;
use crate::{Desk, atlas_hand};

/// The person waits for it, and a helper that does not answer is ended.
const ANSWERS_A_STOP: Duration = Duration::from_secs(2);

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

impl Desk {
    /// The helper starts none of the acts it was asked for before. One that went out cannot be called back.
    fn stop_hand(&self, target: &WorkToStop) -> Became<HandStopped, NotAtWork> {
        let Some(work) = self.at_work().of(&target.0) else {
            return Became::NotDone(NotAtWork::Nothing);
        };
        let sent = on_its_way(work);
        atlas_hand::ask(&AskOf::Stop {}, ANSWERS_A_STOP);
        Became::Done(HandStopped { sent })
    }
}

impl Performs<HandStop> for Desk {
    type Target = WorkToStop;
    type Seen = WorkSeen;

    /// It presses in apps that hold real mail and real money, and a stop lets it press nothing more.
    const ONLY_TAKES_AWAY: Option<EffectOf<HandStop, Self, LineFollows>> =
        Some(|desk, cleared| desk.stop_hand(cleared.target()));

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

    fn perform(
        &self,
        cleared: Cleared<'_, WorkToStop, WorkSeen>,
    ) -> Became<HandStopped, NotAtWork> {
        self.stop_hand(cleared.target())
    }
}

#[cfg(test)]
#[path = "hand_stop_tests.rs"]
mod tests;
