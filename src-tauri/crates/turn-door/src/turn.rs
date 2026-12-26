use agent_talk::TurnLimit;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Road {
    Chat,
    Work,
}

/// Chat: the agent's own session id, which `session/prompt` names and `session/load` brings back.
/// Work: the terminal's id.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct ConversationKey {
    pub road: Road,
    pub id: Uuid,
}

/// Who wrote the request a turn goes by. Only `Person` ends a Refuse.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AskedBy {
    Person,
    /// A line Atlas wrote for a press of theirs.
    App,
}

/// The turn a call belongs to. No open turn, no call.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Turn {
    pub of: ConversationKey,
    /// New for each request.
    pub id: Uuid,
    pub by: AskedBy,
    pub may: Reach,
}

/// How far the calls of a turn may go.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reach {
    Look,
    Act,
}

impl From<TurnLimit> for Reach {
    /// Under `AsksEachWrite` the card before each call stays the judge's.
    fn from(limit: TurnLimit) -> Self {
        match limit {
            TurnLimit::ReadsOnly => Self::Look,
            TurnLimit::Follows | TurnLimit::AsksEachWrite => Self::Act,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_turn_that_only_reads_may_only_look() {
        assert_eq!(Reach::from(TurnLimit::ReadsOnly), Reach::Look);
        assert_eq!(Reach::from(TurnLimit::Follows), Reach::Act);
        assert_eq!(Reach::from(TurnLimit::AsksEachWrite), Reach::Act);
    }
}
