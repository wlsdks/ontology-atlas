use act_door::{Became, Claim, Cleared, EffectOf, LineFollows, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, Text, wire};

use crate::acp::conversations::Conversations;
use crate::acp::conversations::held::ProgramSeen;
use crate::acp::conversations::operations::agent_conversation::ConversationGone;
use crate::acp::conversations::operations::agent_start::{CONVERSATION, LONGEST_NAME};

pub(crate) struct AgentEnd;

#[wire(input)]
pub(crate) struct AgentEndInput {
    conversation: Text<LONGEST_NAME>,
    keeps: EndKeeps,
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
}

impl Operation for AgentEnd {
    const NAME: &'static str = "agent_end";
    const SUMMARY: &'static str = "Ends the program of an agent and all it started.";
}

impl Act for AgentEnd {
    type Input = AgentEndInput;
    type Shown = ();
    type Did = ();
    type Failure = ConversationGone;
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
        };
        let seen = Performs::<AgentEnd>::look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, target: &AgentEndTarget) -> Result<ProgramSeen, ConversationGone> {
        let conversation = self.get(&target.conversation).ok_or(ConversationGone)?;
        Ok(conversation.program_seen())
    }

    fn recorded(target: &AgentEndTarget, seen: &ProgramSeen) -> Record {
        seen.recorded(&target.conversation)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, AgentEndTarget, ProgramSeen>,
    ) -> Became<(), ConversationGone> {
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
    fn ends(&self, target: &AgentEndTarget) -> Became<(), ConversationGone> {
        self.end(&target.conversation, target.keeps)
    }

    /// Blocks until its program is gone.
    pub(in crate::acp::conversations) fn end(
        &self,
        conversation: &str,
        keeps: EndKeeps,
    ) -> Became<(), ConversationGone> {
        let conversation = match keeps {
            EndKeeps::Nothing => self.let_go(conversation),
            EndKeeps::WhatWasSaid => self.get(conversation),
        };
        let Some((conversation, needs)) = conversation.zip(self.needs()) else {
            return Became::NotDone(ConversationGone);
        };
        let ended = conversation
            .program
            .get()
            .map(|program| program.end(needs.programs.as_ref()));
        match ended {
            None | Some(Ok(())) => Became::Done(()),
            Some(Err(error)) => {
                log::warn!("an agent kept running: {error}");
                Became::Unknown
            }
        }
    }
}
