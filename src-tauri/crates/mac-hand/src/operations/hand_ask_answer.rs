use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};
use hand_rules::names::AppPicked;

use crate::Desk;
use crate::asks::Ask;
use crate::conversation::Refused;
use crate::desk::now_ms;
use crate::state::AppName;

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
    /// Until the next turn the person wrote, and then the app is asked for, whatever else allows it.
    Refuse,
    /// The turn that asked: for an app that is allowed, when this turn has read another one.
    ThisRequest,
    ThisConversation,
    /// The app is picked with it, for every agent.
    Always,
}

impl HandAnswer {
    const fn fits(self, ask: &Ask) -> bool {
        match self {
            Self::Refuse => true,
            Self::ThisRequest => ask.also_read.is_some(),
            Self::ThisConversation | Self::Always => ask.also_read.is_none(),
        }
    }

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
    /// No turn is open, or the agent was told to wait for a message: the page sends it a fixed line to go on
    /// once it can hear one.
    pub(crate) send: bool,
}

pub(crate) struct AskToAnswer {
    ask: String,
    answer: HandAnswer,
}

/// The app that was asked for.
#[derive(PartialEq)]
pub(crate) struct AskSeen(AppName);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum HandAskAnswerFailure {
    NobodyWaits,
    /// The question whether this request may also act in an app is no question whether to allow it.
    AnswerDoesNotFit,
    /// The Keychain did not take the pick.
    PickNotKept,
}

#[lists_codes]
impl FailureCode for HandAskAnswerFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NobodyWaits => "hand-ask-not-waiting",
            Self::AnswerDoesNotFit => "hand-answer-not-fitting",
            Self::PickNotKept => "hand-picks-not-kept",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NobodyWaits => FailureClass::Changed,
            Self::AnswerDoesNotFit => FailureClass::Invalid,
            Self::PickNotKept => FailureClass::Outside,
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

impl Desk {
    fn is_answered(&self, id: &str, answer: HandAnswer) -> Result<GoesOn, HandAskAnswerFailure> {
        let not_waiting = HandAskAnswerFailure::NobodyWaits;
        let ask = self.board().asks.find(id).cloned().ok_or(not_waiting)?;
        if matches!(answer, HandAnswer::Always) {
            let picked = AppPicked {
                app: ask.app.clone(),
                name: ask.name.clone(),
                requirement: ask.requirement.clone(),
                at_ms: now_ms(),
            };
            let kept = self.pick(picked);
            kept.map_err(|_| HandAskAnswerFailure::PickNotKept)?;
        }
        let mut board = self.board();
        if board.asks.find(id).is_none() {
            // A stop has just taken it away. What was picked stays picked, and nobody waits for it.
            let is_picked = board.picks.has(&ask.app);
            return is_picked
                .then_some(GoesOn { send: false })
                .ok_or(not_waiting);
        }
        let talk = board.talk(ask.of);
        match answer {
            HandAnswer::Refuse => talk.refuse(ask.app.id.clone(), ask.refusal()),
            HandAnswer::ThisRequest => {
                let read = ask.also_read.as_ref().map(|read| read.all.clone());
                talk.may_act_beside(ask.app.id.clone(), read.unwrap_or_default());
            }
            HandAnswer::ThisConversation => talk.grant(ask.app.clone(), ask.requirement.clone()),
            HandAnswer::Always => {}
        }
        let is_over = !talk.has_open_turn();
        let refuses_app =
            matches!(answer, HandAnswer::Refuse) && matches!(ask.refusal(), Refused::App);
        board.close_asks(|one| one.id == ask.id);
        if refuses_app {
            // No agent works there now, though its call has yet to hear of it.
            board.drop_works(|work| work.is_of(ask.of, &ask.app.id) && work.run.is_none());
        }
        board.waits_no_more(ask.of, |work| work.app.copy.id == ask.app.id);
        self.has_changed();
        Ok(GoesOn {
            send: is_over && !matches!(answer, HandAnswer::Refuse),
        })
    }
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
        let board = self.board();
        let ask = board.asks.find(&target.ask);
        let ask = ask.ok_or(HandAskAnswerFailure::NobodyWaits)?;
        if !target.answer.fits(ask) {
            return Err(HandAskAnswerFailure::AnswerDoesNotFit);
        }
        Ok(AskSeen(ask.told().app))
    }

    fn recorded(target: &AskToAnswer, seen: &AskSeen) -> Record {
        Record::default()
            .name("app", seen.0.id.as_str())
            .name("name", &seen.0.name)
            .name("answer", target.answer.as_str())
    }

    fn perform(
        &self,
        cleared: Cleared<'_, AskToAnswer, AskSeen>,
    ) -> Became<GoesOn, HandAskAnswerFailure> {
        let AskToAnswer { ask, answer } = cleared.target();
        match self.is_answered(ask, *answer) {
            Ok(goes_on) => Became::Done(goes_on),
            Err(why) => Became::NotDone(why),
        }
    }
}
