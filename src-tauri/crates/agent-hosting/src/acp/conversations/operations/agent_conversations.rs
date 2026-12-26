use std::convert::Infallible;

use atlas_contract::{Answers, Millis, Operation, Query, wire};
use turn_engine::Standing;

use crate::acp::conversations::Conversations;
use crate::acp::conversations::held::{OpenTurn, locked};

pub(crate) struct AgentConversations;

#[wire(input)]
pub(crate) struct AgentConversationsInput {}

#[wire(output)]
pub(crate) struct ConversationHeld {
    conversation: String,
    /// The agent's own name for it, once told.
    session: Option<String>,
    /// The window it was begun in.
    window: String,
    runtime: String,
    /// The vault as it was opened.
    vault_path: String,
    /// The fix it works on.
    fix: Option<String>,
    stands: ConversationStands,
    /// How long its open turn has gone on, the waits for the person among it.
    works_for_ms: Option<Millis>,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ConversationStands {
    NoProgram,
    Starting,
    Rests,
    Works,
    WaitsForPerson,
}

impl From<Standing> for ConversationStands {
    fn from(standing: Standing) -> Self {
        match standing {
            Standing::NoProgram => Self::NoProgram,
            Standing::Starting => Self::Starting,
            Standing::Rests => Self::Rests,
            Standing::Works(_) => Self::Works,
            Standing::WaitsForPerson { .. } => Self::WaitsForPerson,
        }
    }
}

impl Operation for AgentConversations {
    const NAME: &'static str = "agent_conversations";
    const SUMMARY: &'static str =
        "The conversations with agents that the app holds, but for those it is ending.";
}

impl Query for AgentConversations {
    const NEVER_WAITS: &'static str = "it reads a map in memory";
    type Input = AgentConversationsInput;
    type Output = Vec<ConversationHeld>;
    type Failure = Infallible;
}

impl Answers<AgentConversations> for Conversations {
    fn answer(&self, _: AgentConversationsInput) -> Result<Vec<ConversationHeld>, Infallible> {
        let held = self.all().into_iter().filter(|held| !held.is_ending());
        let held = held.map(|held| {
            let known = locked(&held.known);
            ConversationHeld {
                conversation: held.id.clone(),
                session: known.session.clone(),
                window: held.window.clone(),
                runtime: held.runtime_id.clone(),
                vault_path: held.vault.clone(),
                fix: held.fix_id.clone(),
                stands: known.standing.into(),
                works_for_ms: known.open_turn.as_ref().map(OpenTurn::lasted),
            }
        });
        Ok(held.collect())
    }
}
