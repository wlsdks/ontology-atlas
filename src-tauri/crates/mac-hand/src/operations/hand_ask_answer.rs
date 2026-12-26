use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};

use crate::Desk;
use crate::state::AppId;

pub(crate) struct HandAskAnswer;

#[wire(input)]
pub(crate) struct HandAskAnswerInput {
    /// The id of an ask `hand_state` told.
    ask: Text<64>,
    answer: HandAnswer,
}

#[wire(input)]
#[derive(Clone, Copy)]
pub(crate) enum HandAnswer {
    /// Until the next turn the person wrote.
    Refuse,
    /// The turn that asked: for an app that is allowed, when this turn has read another one.
    ThisRequest,
    ThisConversation,
    /// The app is picked with it, for every agent.
    Always,
}

impl HandAnswer {
    /// For the act log.
    const fn as_str(self) -> &'static str {
        match self {
            Self::Refuse => "refuse",
            Self::ThisRequest => "this-request",
            Self::ThisConversation => "this-conversation",
            Self::Always => "always",
        }
    }
}

/// What the page does after a press that ends a wait.
#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct GoesOn {
    /// No turn is open, so the page sends the agent its fixed line to go on.
    pub(crate) send: bool,
}

pub(crate) struct AskToAnswer {
    ask: String,
    answer: HandAnswer,
}

/// The app that was asked for.
#[derive(PartialEq)]
pub(crate) struct AskSeen(AppId);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum HandAskAnswerFailure {
    NotWaiting,
}

#[lists_codes]
impl FailureCode for HandAskAnswerFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotWaiting => "hand-ask-not-waiting",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotWaiting => FailureClass::Changed,
        }
    }
}

impl Operation for HandAskAnswer {
    const NAME: &'static str = "hand_ask_answer";
    const SUMMARY: &'static str = "Answers an agent that wants to use an app of this Mac.";
}

impl Act for HandAskAnswer {
    type Input = HandAskAnswerInput;
    type Shown = ();
    type Did = GoesOn;
    type Failure = HandAskAnswerFailure;
}

impl Performs<HandAskAnswer> for Desk {
    type Target = AskToAnswer;
    type Seen = AskSeen;

    fn offer(&self, input: HandAskAnswerInput, _: &Budget) -> OfferOf<HandAskAnswer, Self> {
        let target = AskToAnswer {
            ask: input.ask.as_str().to_owned(),
            answer: input.answer,
        };
        let seen = Performs::<HandAskAnswer>::look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, target: &AskToAnswer) -> Result<AskSeen, HandAskAnswerFailure> {
        let ask = self.asks().find(&target.ask);
        let ask = ask.ok_or(HandAskAnswerFailure::NotWaiting)?;
        Ok(AskSeen(ask.app.id.clone()))
    }

    fn recorded(target: &AskToAnswer, seen: &AskSeen) -> Record {
        Record::default()
            .name("app", seen.0.as_str())
            .name("answer", target.answer.as_str())
    }

    /// Nobody asks yet.
    fn perform(
        &self,
        _: Cleared<'_, AskToAnswer, AskSeen>,
    ) -> Became<GoesOn, HandAskAnswerFailure> {
        Became::NotDone(HandAskAnswerFailure::NotWaiting)
    }
}
