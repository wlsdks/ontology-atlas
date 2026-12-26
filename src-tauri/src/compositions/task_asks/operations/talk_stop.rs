use act_door::{Became, Claim, Cleared, EffectOf, LineFollows, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};
use started_work::NotTyped;

use super::talk_send::{TalkSeen, claim_of};
use super::task_asks::AskingTask;
use crate::compositions::task_asks::reads::Reads;

const LONGEST_ID: usize = 64;

pub(crate) struct TalkStop;

#[wire(input)]
pub(crate) struct TalkStopInput {
    terminal: Text<LONGEST_ID>,
}

pub(crate) struct TalkStopTarget {
    terminal: String,
}

/// Why the agent was told nothing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TalkStopFailure {
    NoTalk,
    /// No turn runs, or none was heard of.
    NotWorking,
    /// The Escape would answer the question. It is answered, or refused, first.
    Asks,
    MenuStands,
    /// Something may stand there that would take the Escape. The person presses it in the terminal.
    LineNotFound,
    /// It was told to stop a moment ago, or a message is being typed.
    Busy,
    Gone,
}

#[lists_codes]
impl FailureCode for TalkStopFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NoTalk => "talk-stop-no-talk",
            Self::NotWorking => "talk-stop-not-working",
            Self::Asks => "talk-stop-agent-asks",
            Self::MenuStands => "talk-stop-menu-stands",
            Self::LineNotFound => "talk-stop-line-not-found",
            Self::Busy => "talk-stop-busy",
            Self::Gone => "talk-stop-agent-gone",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NoTalk
            | Self::NotWorking
            | Self::Asks
            | Self::MenuStands
            | Self::LineNotFound
            | Self::Busy
            | Self::Gone => FailureClass::Changed,
        }
    }
}

impl TalkStopFailure {
    const fn of_not_typed(why: NotTyped) -> Self {
        match why {
            NotTyped::NotHeard | NotTyped::NotWorking => Self::NotWorking,
            NotTyped::Gone => Self::Gone,
            NotTyped::Asks => Self::Asks,
            NotTyped::MenuStands => Self::MenuStands,
            NotTyped::LineNotFound => Self::LineNotFound,
            // A stop goes whatever stands in the line, so the last two say nothing of it.
            NotTyped::Busy | NotTyped::HalfTyped | NotTyped::JustTyped => Self::Busy,
        }
    }
}

impl Operation for TalkStop {
    const NAME: &'static str = "talk_stop";
    const SUMMARY: &'static str = "Has the agent of a terminal stop its turn, by one Escape.";
}

impl Act for TalkStop {
    type Input = TalkStopInput;
    type Shown = ();
    /// It was told so. The conversation says when the turn ended.
    type Did = ();
    type Failure = TalkStopFailure;
}

impl Reads {
    fn stop_turn(&self, target: &TalkStopTarget) -> Became<(), TalkStopFailure> {
        match self.work.stop_turn(&target.terminal) {
            Ok(()) => Became::Done(()),
            Err(why) => Became::NotDone(TalkStopFailure::of_not_typed(why)),
        }
    }
}

impl Performs<TalkStop> for Reads {
    type Target = TalkStopTarget;
    type Seen = TalkSeen;

    /// The agent may be what fills the disk, and a stop lets it do nothing more.
    const ONLY_TAKES_AWAY: Option<EffectOf<TalkStop, Self, LineFollows>> =
        Some(|reads, cleared| reads.stop_turn(cleared.target()));

    fn offer(&self, input: TalkStopInput, _: &Budget) -> OfferOf<TalkStop, Self> {
        let terminal = input.terminal.as_str().to_owned();
        let target = TalkStopTarget { terminal };
        let seen = Performs::<TalkStop>::look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, target: &TalkStopTarget) -> Result<TalkSeen, TalkStopFailure> {
        let task = self.talks.task_of(&target.terminal);
        let task = task.map(AskingTask::of).ok_or(TalkStopFailure::NoTalk)?;
        Ok(TalkSeen { task })
    }

    fn recorded(_: &TalkStopTarget, seen: &TalkSeen) -> Record {
        Record::default().name("task", seen.task.as_str())
    }

    fn perform(
        &self,
        cleared: Cleared<'_, TalkStopTarget, TalkSeen>,
    ) -> Became<(), TalkStopFailure> {
        self.stop_turn(cleared.target())
    }

    fn claims(targets: &[(TalkStopTarget, TalkSeen)]) -> Vec<Claim> {
        let terminals = targets.iter().map(|(target, _)| target.terminal.as_str());
        terminals.flat_map(claim_of).collect()
    }
}
