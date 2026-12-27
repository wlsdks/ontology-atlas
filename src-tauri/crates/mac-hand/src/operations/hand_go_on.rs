use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, Text, wire};

use super::hand_ask_answer::GoesOn;
use super::hand_stop::{NotAtWork, WorkSeen, work_seen};
use crate::Desk;
use crate::state::HandWaits;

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

impl Desk {
    fn goes_on(&self, target: &WorkToGoOn) -> Option<GoesOn> {
        let mut held = self.board();
        let board = &mut *held;
        let (of, talk) = board.talk_named(&target.conversation)?;
        // An agent that was stopped was told to do nothing until it is written to.
        let was_stopped = talk.stopped_in().is_some();
        talk.go_on();
        let send = was_stopped || !talk.has_open_turn();
        let (mut apps, mut stopped) = (Vec::new(), Vec::new());
        for work in board.works.all_mut().filter(|work| work.of == of) {
            if let Some(run) = &mut work.run {
                run.goes_on();
            }
            if work.is_turn_open && std::mem::take(&mut work.is_stopped) {
                stopped.push(work.app.copy.id.clone());
            }
            apps.push(work.app.copy.id.clone());
        }
        if target.while_in_front {
            let talk = board.talk(of);
            for app in apps {
                talk.may_act_in_front(app);
            }
        }
        // A question still waits for its own answer.
        board.waits_no_more(of, |work| work.waits != HandWaits::Person);
        for app in &stopped {
            board.tell_work(of, app);
        }
        self.has_changed();
        Some(GoesOn { send })
    }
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

    fn perform(&self, cleared: Cleared<'_, WorkToGoOn, WorkSeen>) -> Became<GoesOn, NotAtWork> {
        self.goes_on(cleared.target())
            .map_or(Became::NotDone(NotAtWork::Nothing), Became::Done)
    }
}
