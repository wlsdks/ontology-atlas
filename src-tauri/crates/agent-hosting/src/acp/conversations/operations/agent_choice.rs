use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record};
use agent_protocol::{ModeId, ModelId};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};
use tauri::async_runtime::block_on;
use turn_engine::{Delivery, NotChosen};

use crate::acp::conversations::Conversations;
use crate::acp::conversations::held::ProgramSeen;
use crate::acp::conversations::operations::agent_start::LONGEST_NAME;

/// It decides what the agent may do unasked, so it is an act and leaves its line.
pub(crate) struct AgentChoice;

#[wire(input)]
pub(crate) struct AgentChoiceInput {
    conversation: Text<LONGEST_NAME>,
    of: ChoiceAsked,
}

#[wire(input)]
pub(crate) enum ChoiceAsked {
    Model { model: Text<LONGEST_NAME> },
    Mode { mode: Text<LONGEST_NAME> },
}

pub(crate) struct AgentChoiceTarget {
    conversation: String,
    of: Choice,
}

enum Choice {
    Model(ModelId),
    Mode(ModeId),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum AgentChoiceFailure {
    ConversationGone,
    NotOpen,
    /// It lets writes through unasked, or may while every write must ask.
    MayNotAsk,
}

#[lists_codes]
impl FailureCode for AgentChoiceFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::ConversationGone => "choice-conversation-gone",
            Self::NotOpen => "choice-not-open",
            Self::MayNotAsk => "choice-may-not-ask",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::ConversationGone => FailureClass::Changed,
            Self::NotOpen => FailureClass::NotNow,
            Self::MayNotAsk => FailureClass::NotAllowed,
        }
    }
}

impl Operation for AgentChoice {
    const NAME: &'static str = "agent_choice";
    const SUMMARY: &'static str = "Chooses the model or the mode of a conversation with an agent.";
}

impl Act for AgentChoice {
    type Input = AgentChoiceInput;
    type Shown = ();
    type Did = ();
    type Failure = AgentChoiceFailure;
}

impl Performs<AgentChoice> for Conversations {
    type Target = AgentChoiceTarget;
    type Seen = ProgramSeen;

    fn offer(&self, input: AgentChoiceInput, _: &Budget) -> OfferOf<AgentChoice, Self> {
        let target = AgentChoiceTarget {
            conversation: input.conversation.as_str().to_string(),
            of: match input.of {
                ChoiceAsked::Model { model } => Choice::Model(ModelId::new(model.as_str())),
                ChoiceAsked::Mode { mode } => Choice::Mode(ModeId::new(mode.as_str())),
            },
        };
        let seen = Performs::<AgentChoice>::look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, target: &AgentChoiceTarget) -> Result<ProgramSeen, AgentChoiceFailure> {
        let held = self.get(&target.conversation);
        let held = held.map(|held| held.program_seen());
        held.ok_or(AgentChoiceFailure::ConversationGone)
    }

    fn recorded(target: &AgentChoiceTarget, seen: &ProgramSeen) -> Record {
        let record = seen.recorded(&target.conversation);
        // Never which: the name is the program's own text.
        let of = match &target.of {
            Choice::Model(_) => "model",
            Choice::Mode(_) => "mode",
        };
        record.name("of", of)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, AgentChoiceTarget, ProgramSeen>,
    ) -> Became<(), AgentChoiceFailure> {
        let target = cleared.target();
        let Some(held) = self.get(&target.conversation) else {
            return Became::NotDone(AgentChoiceFailure::ConversationGone);
        };
        let taken = match &target.of {
            Choice::Model(model) => block_on(held.handle.choose_model(model.clone())),
            Choice::Mode(mode) => block_on(held.handle.choose_mode(mode.clone())),
        };
        let Ok(taken) = taken else {
            return Became::NotDone(AgentChoiceFailure::ConversationGone);
        };
        match taken.answer {
            Ok(()) => match block_on(taken.delivery()) {
                Delivery::Reached => Became::Done(()),
                Delivery::NotSent => Became::NotDone(AgentChoiceFailure::NotOpen),
                Delivery::Unknown => Became::Unknown,
            },
            Err(NotChosen::NotOpen) => Became::NotDone(AgentChoiceFailure::NotOpen),
            Err(NotChosen::MayNotAsk) => Became::NotDone(AgentChoiceFailure::MayNotAsk),
        }
    }

    fn claims(targets: &[(AgentChoiceTarget, ProgramSeen)]) -> Vec<Claim> {
        let names = targets.iter().map(|(target, _)| &target.conversation);
        names
            .map(|name| Claim::named("choices", name.as_str()))
            .collect()
    }
}
