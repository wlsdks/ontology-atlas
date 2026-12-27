use agent_talk::{TurnLimit, WrittenBy};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Road {
    Chat,
    Work,
}

/// Chat: the id by which its panel knows the conversation, which stays as another run goes on with it.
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

impl From<WrittenBy> for AskedBy {
    fn from(by: WrittenBy) -> Self {
        match by {
            WrittenBy::Person => Self::Person,
            WrittenBy::App => Self::App,
        }
    }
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

/// How far the calls of a turn may go. In each, a call goes only by an allow of its own, given at the door
/// (`OpenDoor::allow_once`): the door cannot tell the agent from what it began.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reach {
    Look,
    Act,
    /// The person is asked about each act. A look is not one, so it opens no app.
    ActOnceAllowed,
}

impl Reach {
    #[must_use]
    pub const fn stricter(self, other: Self) -> Self {
        match (self, other) {
            (Self::Look, _) | (_, Self::Look) => Self::Look,
            (Self::ActOnceAllowed, _) | (_, Self::ActOnceAllowed) => Self::ActOnceAllowed,
            (Self::Act, Self::Act) => Self::Act,
        }
    }
}

impl From<TurnLimit> for Reach {
    fn from(limit: TurnLimit) -> Self {
        match limit {
            TurnLimit::ReadsOnly => Self::Look,
            TurnLimit::Follows => Self::Act,
            TurnLimit::AsksEachWrite => Self::ActOnceAllowed,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn how_far_a_turn_goes_is_what_it_is_held_to() {
        assert_eq!(Reach::from(TurnLimit::ReadsOnly), Reach::Look);
        assert_eq!(Reach::from(TurnLimit::Follows), Reach::Act);
        assert_eq!(Reach::from(TurnLimit::AsksEachWrite), Reach::ActOnceAllowed);
    }
}
