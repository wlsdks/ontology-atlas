use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record};
use agent_talk::{TurnLimit, WhyNotEntered, WrittenBy};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};
use started_work::{LONGEST_MESSAGE, NoMessage, NotTyped, OwnMessage, Sent};
use uuid::Uuid;

use crate::compositions::task_asks::reads::Reads;
use crate::compositions::task_asks::talks::Whose;

const LONGEST_ID: usize = 64;

pub(crate) struct TalkSend;

/// A terminal is enough: whoever shows a conversation knows the one it goes on in.
#[wire(input)]
pub(crate) struct TalkSendInput {
    terminal: Text<LONGEST_ID>,
    /// The page's own, a UUID. A message of the same id is typed once.
    id: Text<LONGEST_ID>,
    /// Past the limit it is refused by name, so one that is far longer still comes this far.
    text: Text<{ 50 * LONGEST_MESSAGE }>,
    /// What this message lets the agent do. The strictest holds of this, of the whole conversation's, and of
    /// each message that is still under way.
    limit: TurnLimit,
    /// Who wrote it. `None` for one that is answered without the hand.
    hand_for: Option<WrittenBy>,
}

pub(crate) struct TalkSendTarget {
    terminal: String,
    message: OwnMessage,
    limit: TurnLimit,
}

/// The conversation that goes on in the terminal.
#[derive(PartialEq)]
pub(crate) struct TalkSeen {
    pub(super) whose: Whose,
}

/// What became of the message in the terminal. The conversation goes on telling it.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TalkSent {
    Entered,
    /// A command. What came of it stands in the terminal, and the conversation need not tell it.
    CommandEntered,
    /// A line for the shell: it stands in the input line, and the person enters it there.
    TypedOnly,
    /// This message was given before.
    Known,
    /// Nothing was typed and nothing is told of it. The agent rests, and is held to another limit from its next
    /// start on: `talk_open` goes on with the conversation, with this message and its limit.
    NeedsNewStart,
    /// It may stand in the input line of the terminal.
    NotEntered {
        why: WhyNotEntered,
    },
}

/// Why nothing was typed into the terminal.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TalkSendFailure {
    NoTalk,
    NoId,
    Empty,
    TooLong,
    NotHeard,
    Gone,
    Asks,
    MenuStands,
    LineNotFound,
    HalfTyped,
    JustTyped,
    Busy,
    /// Its limit needs a new start of the agent, which would cut off the turn that runs.
    OtherLimitInTurn,
}

#[lists_codes]
impl FailureCode for TalkSendFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NoTalk => "talk-send-no-talk",
            Self::NoId => "talk-send-no-id",
            Self::Empty => "talk-send-empty",
            Self::TooLong => "talk-send-too-long",
            Self::NotHeard => "talk-send-not-heard",
            Self::Gone => "talk-send-agent-gone",
            Self::Asks => "talk-send-agent-asks",
            Self::MenuStands => "talk-send-menu-stands",
            Self::LineNotFound => "talk-send-line-not-found",
            Self::HalfTyped => "talk-send-half-typed",
            Self::JustTyped => "talk-send-just-typed",
            Self::Busy => "talk-send-busy",
            Self::OtherLimitInTurn => "talk-send-other-limit-in-turn",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NoId | Self::Empty | Self::TooLong => FailureClass::Invalid,
            Self::NoTalk
            | Self::NotHeard
            | Self::Gone
            | Self::Asks
            | Self::MenuStands
            | Self::LineNotFound
            | Self::HalfTyped
            | Self::JustTyped
            | Self::Busy
            | Self::OtherLimitInTurn => FailureClass::Changed,
        }
    }
}

impl TalkSendFailure {
    const fn of_not_typed(why: NotTyped) -> Self {
        match why {
            NotTyped::NotHeard => Self::NotHeard,
            // A message needs no turn, so none is refused for want of one.
            NotTyped::Gone | NotTyped::NotWorking => Self::Gone,
            NotTyped::Asks => Self::Asks,
            NotTyped::MenuStands => Self::MenuStands,
            NotTyped::LineNotFound => Self::LineNotFound,
            NotTyped::HalfTyped => Self::HalfTyped,
            NotTyped::JustTyped => Self::JustTyped,
            NotTyped::Busy => Self::Busy,
            NotTyped::OtherLimitInTurn => Self::OtherLimitInTurn,
        }
    }
}

impl TalkSendFailure {
    const fn of_no_message(why: NoMessage) -> Self {
        match why {
            NoMessage::Empty => Self::Empty,
            NoMessage::TooLong => Self::TooLong,
        }
    }
}

impl Operation for TalkSend {
    const NAME: &'static str = "talk_send";
    const SUMMARY: &'static str =
        "Sends the person's message to the agent of a terminal, as if it was typed there.";
}

impl Act for TalkSend {
    type Input = TalkSendInput;
    /// The person sends the words they wrote.
    type Shown = ();
    type Did = TalkSent;
    type Failure = TalkSendFailure;
}

/// What is typed into one terminal goes one after another; the terminals wait for none of each other.
pub(super) fn claim_of(terminal: &str) -> Vec<Claim> {
    vec![Claim::named("terminal", terminal)]
}

impl Performs<TalkSend> for Reads {
    type Target = TalkSendTarget;
    type Seen = TalkSeen;

    fn offer(&self, input: TalkSendInput, _: &Budget) -> OfferOf<TalkSend, Self> {
        let read = || {
            let id = Uuid::parse_str(input.id.as_str()).map_err(|_| TalkSendFailure::NoId)?;
            let target = TalkSendTarget {
                terminal: input.terminal.as_str().to_owned(),
                message: OwnMessage::new(id, input.text.as_str())
                    .map_err(TalkSendFailure::of_no_message)?
                    .held_to(input.limit)
                    .written_by(input.hand_for),
                limit: input.limit,
            };
            let seen = Performs::<TalkSend>::look(self, &target)?;
            Ok((target, seen))
        };
        Ok(Offered {
            shown: (),
            targets: vec![read().map_err(Halt::Refused)?],
        })
    }

    fn look(&self, target: &TalkSendTarget) -> Result<TalkSeen, TalkSendFailure> {
        let whose = self.talks.whose(&target.terminal);
        let whose = whose.ok_or(TalkSendFailure::NoTalk)?;
        Ok(TalkSeen { whose })
    }

    /// Never a word of the message, nor how long it is.
    fn recorded(target: &TalkSendTarget, seen: &TalkSeen) -> Record {
        let record = seen.whose.recorded();
        match target.limit {
            TurnLimit::Follows => record,
            limit => record.name("limit", limit.word()),
        }
    }

    fn perform(
        &self,
        cleared: Cleared<'_, TalkSendTarget, TalkSeen>,
    ) -> Became<TalkSent, TalkSendFailure> {
        let TalkSendTarget {
            terminal,
            message,
            limit,
        } = cleared.target();
        // An agent that is being ended for having nothing to do takes no message.
        let Some(_sending) = self.talks.begins_to_send(terminal) else {
            return Became::NotDone(TalkSendFailure::Gone);
        };
        self.talks.takes_message(terminal, *limit);
        match self.work.send(terminal, message) {
            Ok(Sent::Entered) => Became::Done(TalkSent::Entered),
            Ok(Sent::CommandEntered) => Became::Done(TalkSent::CommandEntered),
            Ok(Sent::TypedOnly) => Became::Done(TalkSent::TypedOnly),
            Ok(Sent::Known) => Became::Done(TalkSent::Known),
            Ok(Sent::NeedsNewStart) => Became::Done(TalkSent::NeedsNewStart),
            Ok(Sent::NotEntered(why)) => Became::Done(TalkSent::NotEntered { why }),
            Err(why) => Became::NotDone(TalkSendFailure::of_not_typed(why)),
        }
    }

    fn word(did: &TalkSent) -> &'static str {
        match did {
            TalkSent::Entered => "done",
            TalkSent::CommandEntered => "command",
            TalkSent::TypedOnly => "typed",
            TalkSent::Known => "known",
            TalkSent::NeedsNewStart => "needs-new-start",
            TalkSent::NotEntered { .. } => "not-entered",
        }
    }

    fn recorded_after(did: &TalkSent) -> Record {
        let TalkSent::NotEntered { why } = did else {
            return Record::default();
        };
        let why = match why {
            WhyNotEntered::PersonTyped => "person-typed",
            WhyNotEntered::Asks => "agent-asks",
            WhyNotEntered::MenuStands => "menu-stands",
            WhyNotEntered::LineNotFound => "line-not-found",
            WhyNotEntered::NotThere => "not-there",
            WhyNotEntered::Gone => "agent-gone",
            WhyNotEntered::NothingHolds => "nothing-holds",
            WhyNotEntered::LeftToThePerson => "left-to-the-person",
        };
        Record::default().name("why", why)
    }

    fn claims(targets: &[(TalkSendTarget, TalkSeen)]) -> Vec<Claim> {
        let terminals = targets.iter().map(|(target, _)| target.terminal.as_str());
        terminals.flat_map(claim_of).collect()
    }
}

#[cfg(all(test, target_os = "macos"))]
#[path = "talk_send_tests.rs"]
mod tests;
