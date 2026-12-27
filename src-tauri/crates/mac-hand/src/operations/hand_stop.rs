use std::time::Duration;

use act_door::{Became, Cleared, EffectOf, LineFollows, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};
use hand_rules::wire::{AskOf, ToldOf};

use crate::Desk;
use crate::at_work::Work;
use crate::atlas_hand::answered;
use crate::board::Board;
use crate::run::Run;
use crate::state::AppName;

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

/// An act that is written down, and of which nobody has told yet what became.
struct OnItsWay {
    /// The number the helper was asked with; none for the opening of an app.
    asked: Option<u64>,
    part: String,
}

/// The app the conversation works in.
#[derive(PartialEq)]
pub(crate) struct WorkSeen(AppName);

impl WorkSeen {
    pub(super) fn recorded(&self) -> Record {
        Record::default()
            .name("app", self.0.id.as_str())
            .name("name", &self.0.name)
    }
}

pub(super) fn work_seen(desk: &Desk, conversation: &str) -> Result<WorkSeen, NotAtWork> {
    let app = seen(&mut desk.board(), conversation);
    app.map(WorkSeen).ok_or(NotAtWork::Nothing)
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
        let Some(on_its_way) = self.lets_nothing_start(&target.0) else {
            return Became::NotDone(NotAtWork::Nothing);
        };
        let stopped = self.hand().living().and_then(|life| {
            let asked = self.hand().send(life, AskOf::Stop {})?;
            answered(self.hand(), life, &asked, ANSWERS_A_STOP).ok()
        });
        // The helper knows which act it was asked for has gone out. Without its word each one may have, and
        // so may what Atlas does itself.
        let may_have_gone = |act: &OnItsWay| match (&stopped, act.asked) {
            (Some(ToldOf::Stopped { sent }), Some(asked)) => *sent == Some(asked),
            _ => true,
        };
        Became::Done(HandStopped {
            sent: on_its_way
                .into_iter()
                .rfind(may_have_gone)
                .map(|act| act.part),
        })
    }

    /// The acts on their way. `None` for a conversation with nothing to stop.
    fn lets_nothing_start(&self, conversation: &str) -> Option<Vec<OnItsWay>> {
        let mut held = self.board();
        let board = &mut *held;
        let app = seen(board, conversation)?;
        let (of, talk) = board.talk_named(conversation)?;
        talk.stop(app);
        board.close_asks(|ask| ask.of == of);
        let works = board.works.all_mut().filter(|work| work.of == of);
        let on_its_way = works
            .filter_map(|work| {
                let part = work.run.as_mut().and_then(Run::is_stopped)?;
                Some(OnItsWay {
                    asked: work.sent.map(|(_, id)| id),
                    part,
                })
            })
            .collect();
        board.waits_no_more(of, |_| true);
        self.has_changed();
        Some(on_its_way)
    }
}

/// The app it works in or waits for, else the one it was stopped in.
fn seen(board: &mut Board, conversation: &str) -> Option<AppName> {
    let first = board.works.in_conversation(conversation).next();
    let first = first.map(Work::name);
    first.or_else(|| board.talk_named(conversation)?.1.stopped_in().cloned())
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
