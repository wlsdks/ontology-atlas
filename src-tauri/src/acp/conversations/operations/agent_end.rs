use act_door::{Became, Claim, Cleared, EffectOf, LineFollows, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};

use crate::acp::conversations::Conversations;
use crate::acp::conversations::held::ProgramSeen;
use crate::acp::conversations::operations::agent_start::{CONVERSATION, LONGEST_NAME};
use crate::acp::session::agent_process::Tree;
use crate::acp::session::held_program::End;

pub(crate) struct AgentEnd;

#[wire(input)]
pub(crate) struct AgentEndInput {
    conversation: Text<LONGEST_NAME>,
    keeps: EndKeeps,
    how: EndHow,
}

/// One act with two offers: the second ends what the first left running.
#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum EndHow {
    /// It gets two seconds to save what it holds. The answer is unknown where it still runs then.
    Asked,
    /// Refused unless it was asked, and still runs. What it did not save is lost.
    AtOnce,
}

#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum EndKeeps {
    Nothing,
    /// What was said, for a request that starts its program again.
    WhatWasSaid,
}

pub(crate) struct AgentEndTarget {
    conversation: String,
    keeps: EndKeeps,
    how: EndHow,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum AgentEndFailure {
    ConversationGone,
    NotAskedYet,
}

#[lists_codes]
impl FailureCode for AgentEndFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::ConversationGone => "conversation-gone",
            Self::NotAskedYet => "agent-not-asked-yet",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::ConversationGone => FailureClass::Changed,
            Self::NotAskedYet => FailureClass::NotNow,
        }
    }
}

impl Operation for AgentEnd {
    const NAME: &'static str = "agent_end";
    const SUMMARY: &'static str = "Ends the program of an agent and all it started.";
}

impl Act for AgentEnd {
    type Input = AgentEndInput;
    type Shown = ();
    type Did = ();
    type Failure = AgentEndFailure;
}

impl Performs<AgentEnd> for Conversations {
    type Target = AgentEndTarget;
    type Seen = ProgramSeen;

    /// What the agent runs may be what fills the disk. The one act that says so.
    const ONLY_TAKES_AWAY: Option<EffectOf<AgentEnd, Self, LineFollows>> =
        Some(|conversations, cleared| conversations.ends(cleared.target()));

    fn offer(&self, input: AgentEndInput, _: &Budget) -> OfferOf<AgentEnd, Self> {
        let target = AgentEndTarget {
            conversation: input.conversation.as_str().to_string(),
            keeps: input.keeps,
            how: input.how,
        };
        let seen = Performs::<AgentEnd>::look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, target: &AgentEndTarget) -> Result<ProgramSeen, AgentEndFailure> {
        let conversation = self.get(&target.conversation);
        let conversation = conversation.ok_or(AgentEndFailure::ConversationGone)?;
        if target.how == EndHow::AtOnce && !conversation.went_on() {
            return Err(AgentEndFailure::NotAskedYet);
        }
        Ok(conversation.program_seen())
    }

    fn recorded(target: &AgentEndTarget, seen: &ProgramSeen) -> Record {
        seen.recorded(&target.conversation)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, AgentEndTarget, ProgramSeen>,
    ) -> Became<(), AgentEndFailure> {
        self.ends(cleared.target())
    }

    fn claims(targets: &[(AgentEndTarget, ProgramSeen)]) -> Vec<Claim> {
        let names = targets.iter().map(|(target, _)| &target.conversation);
        names
            .map(|name| Claim::named(CONVERSATION, name.as_str()))
            .collect()
    }
}

impl Conversations {
    fn ends(&self, target: &AgentEndTarget) -> Became<(), AgentEndFailure> {
        let how = match target.how {
            EndHow::Asked => End::Asked,
            EndHow::AtOnce => End::AtOnce,
        };
        self.end(&target.conversation, target.keeps, how)
    }

    /// Blocks until its program is gone, or is known to go on. One that goes on keeps its conversation, or
    /// nobody could ask again.
    fn end(&self, id: &str, keeps: EndKeeps, how: End) -> Became<(), AgentEndFailure> {
        let found = match keeps {
            EndKeeps::Nothing => self.let_go(id),
            EndKeeps::WhatWasSaid => self.get(id),
        };
        let Some((conversation, needs)) = found.zip(self.needs()) else {
            return Became::NotDone(AgentEndFailure::ConversationGone);
        };
        let closings = self.closings_of(&conversation.window);
        let program = conversation.program.get();
        let ended = program.map(|program| program.end(needs.programs.as_ref(), how));
        match ended {
            None | Some(Ok(Tree::Gone)) => return Became::Done(()),
            Some(Ok(Tree::StillRuns)) => log::warn!("an agent was asked to end and still runs"),
            Some(Err(error)) => log::warn!("an agent kept running: {error}"),
        }
        let window = conversation.window.clone();
        self.keep(conversation);
        if self.closings_of(&window) != closings {
            // Its window closed meanwhile, and nobody could ask again.
            drop(self.let_go(id));
        }
        Became::Unknown
    }
}
