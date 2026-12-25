use atlas_contract::{Cue, Gives, Operation, Text, wire};
use turn_engine::TurnId;

use crate::acp::conversations::Conversations;
use crate::acp::conversations::operations::agent_conversation::ConversationGone;
use crate::acp::conversations::operations::agent_start::LONGEST_NAME;

pub(crate) struct AgentTurnStop;

#[wire(input)]
pub(crate) struct AgentTurnStopInput {
    conversation: Text<LONGEST_NAME>,
    /// The turn the person saw, so a late press stops no later one.
    turn: u32,
}

impl Operation for AgentTurnStop {
    const NAME: &'static str = "agent_turn_stop";
    const SUMMARY: &'static str = "Stops the turn an agent works on, whatever waits before it.";
}

/// A stop takes power away and is never refused, so it needs no offer and no line in the log: a log that
/// cannot be written must not keep an agent running.
impl Cue for AgentTurnStop {
    const NEVER_WAITS: &'static str = "it writes one cell in memory";
    type Input = AgentTurnStopInput;
    type Failure = ConversationGone;
}

impl Gives<AgentTurnStop> for Conversations {
    fn give(&self, asked: AgentTurnStopInput) -> Result<(), ConversationGone> {
        let conversation = self.get(asked.conversation.as_str());
        let conversation = conversation.ok_or(ConversationGone)?;
        conversation.handle.stop(TurnId::told(asked.turn));
        Ok(())
    }
}
