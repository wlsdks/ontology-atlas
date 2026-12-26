use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record};
use agent_talk::TurnLimit;
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};
use started_work::HeldFrom;

use super::talk_left_running::LeftRunning;
use super::talk_send::{TalkSeen, claim_of};
use crate::compositions::task_asks::reads::Reads;

const LONGEST_ID: usize = 64;

pub(crate) struct TalkHold;

#[wire(input)]
pub(crate) struct TalkHoldInput {
    /// One in which an agent of a panel runs.
    terminal: Text<LONGEST_ID>,
    /// In the place of the one before, for every message from here on and for the turn that runs.
    limit_of_talk: TurnLimit,
    /// It asks before each write also when it is gone on with later, whatever the settings say then.
    keeps_asking: bool,
}

pub(crate) struct TalkHoldTarget {
    terminal: String,
    limit_of_talk: TurnLimit,
    keeps_asking: bool,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum TalkHeld {
    Now {},
    /// Only a new start holds its program to so much, so the agent was ended, with the turn that ran. The next
    /// message goes on with the conversation through `talk_open`.
    FromItsNextStart {
        /// What the agent had started that ended with it. Nobody can ask for it later.
        ended: LeftRunning,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TalkHoldFailure {
    /// No panel has a conversation there.
    NoTalk,
    /// The agent has left, or the limit could not be written where its hooks look. The next agent of the
    /// conversation is held to it.
    NotHeld,
}

#[lists_codes]
impl FailureCode for TalkHoldFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NoTalk => "talk-hold-no-talk",
            Self::NotHeld => "talk-hold-not-held",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NoTalk | Self::NotHeld => FailureClass::Changed,
        }
    }
}

impl Operation for TalkHold {
    const NAME: &'static str = "talk_hold";
    const SUMMARY: &'static str =
        "Holds a panel's conversation to a limit from now on, as a setting that was switched does.";
}

impl Act for TalkHold {
    type Input = TalkHoldInput;
    type Shown = ();
    type Did = TalkHeld;
    type Failure = TalkHoldFailure;
}

impl Performs<TalkHold> for Reads {
    type Target = TalkHoldTarget;
    type Seen = TalkSeen;

    fn offer(&self, input: TalkHoldInput, _: &Budget) -> OfferOf<TalkHold, Self> {
        let target = TalkHoldTarget {
            terminal: input.terminal.as_str().to_owned(),
            limit_of_talk: input.limit_of_talk,
            keeps_asking: input.keeps_asking,
        };
        let seen = Performs::<TalkHold>::look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, target: &TalkHoldTarget) -> Result<TalkSeen, TalkHoldFailure> {
        let whose = self.talks.of_a_panel(&target.terminal);
        let whose = whose.ok_or(TalkHoldFailure::NoTalk)?;
        Ok(TalkSeen { whose })
    }

    fn recorded(target: &TalkHoldTarget, seen: &TalkSeen) -> Record {
        let limit = target.limit_of_talk.word();
        seen.whose.recorded().name("limit", limit)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, TalkHoldTarget, TalkSeen>,
    ) -> Became<TalkHeld, TalkHoldFailure> {
        let target = cleared.target();
        self.talks
            .hold(&target.terminal, target.limit_of_talk, target.keeps_asking);
        match self.work.hold(&target.terminal, target.limit_of_talk) {
            Some(HeldFrom::Now) => Became::Done(TalkHeld::Now {}),
            // It would go on under less until then, whatever the person writes in its terminal.
            Some(HeldFrom::ItsNextStart) => {
                let ended = self.left_running(&target.terminal);
                if self.ends_agent(&target.terminal) {
                    Became::Done(TalkHeld::FromItsNextStart { ended })
                } else {
                    Became::NotDone(TalkHoldFailure::NotHeld)
                }
            }
            None => Became::NotDone(TalkHoldFailure::NotHeld),
        }
    }

    fn word(did: &TalkHeld) -> &'static str {
        match did {
            TalkHeld::Now {} => "done",
            TalkHeld::FromItsNextStart { .. } => "ended",
        }
    }

    fn claims(targets: &[(TalkHoldTarget, TalkSeen)]) -> Vec<Claim> {
        let terminals = targets.iter().map(|(target, _)| target.terminal.as_str());
        terminals.flat_map(claim_of).collect()
    }
}
