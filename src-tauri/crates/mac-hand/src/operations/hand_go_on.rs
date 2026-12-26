use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, Text, wire};

use super::hand_ask_answer::GoesOn;
use super::hand_stop::{NotAtWork, WorkSeen, work_seen};
use crate::Desk;

pub(crate) struct HandGoOn;

#[wire(input)]
pub(crate) struct HandGoOnInput {
    conversation: Text<64>,
    /// The person lets it work while they are in the app themselves.
    while_in_front: bool,
}

pub(crate) struct WorkToGoOn {
    conversation: String,
    while_in_front: bool,
}

impl Operation for HandGoOn {
    const NAME: &'static str = "hand_go_on";
    const SUMMARY: &'static str = "Lets an agent that waits or was stopped go on in its app.";
}

impl Act for HandGoOn {
    type Input = HandGoOnInput;
    type Shown = ();
    type Did = GoesOn;
    type Failure = NotAtWork;
}

impl Performs<HandGoOn> for Desk {
    type Target = WorkToGoOn;
    type Seen = WorkSeen;

    fn offer(&self, input: HandGoOnInput, _: &Budget) -> OfferOf<HandGoOn, Self> {
        let target = WorkToGoOn {
            conversation: input.conversation.as_str().to_owned(),
            while_in_front: input.while_in_front,
        };
        let seen = Performs::<HandGoOn>::look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, target: &WorkToGoOn) -> Result<WorkSeen, NotAtWork> {
        work_seen(self, &target.conversation)
    }

    fn recorded(target: &WorkToGoOn, seen: &WorkSeen) -> Record {
        let front = u64::from(target.while_in_front);
        seen.recorded().number("while_in_front", front)
    }

    /// Nothing is under way yet.
    fn perform(&self, _: Cleared<'_, WorkToGoOn, WorkSeen>) -> Became<GoesOn, NotAtWork> {
        Became::NotDone(NotAtWork::Nothing)
    }
}
