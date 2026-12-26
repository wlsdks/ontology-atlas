use hand_rules::answers::Code;
use turn_door::{AnswersTurn, Cancelled, ConversationKey, ToolAnswer, ToolCall, ToolSpec, Turn};

use crate::Desk;

impl AnswersTurn for Desk {
    /// None yet, so no agent has a way to call.
    fn tools(&self) -> Vec<ToolSpec> {
        Vec::new()
    }

    fn call(&self, _turn: &Turn, _call: ToolCall, _cancelled: &Cancelled) -> ToolAnswer {
        ToolAnswer {
            text: Code::NotPicked.as_str().to_owned(),
            is_error: true,
        }
    }

    fn turn_begins(&self, _turn: &Turn) {}

    fn turn_over(&self, _turn: &Turn) {}

    fn refused_another(&self, _of: Option<&ConversationKey>) {}
}

#[cfg(test)]
mod tests {
    use turn_door::{AskedBy, NO_TURN, Reach, Road};
    use uuid::Uuid;

    use super::*;

    #[test]
    fn a_desk_with_nothing_picked_lends_no_tool_and_lets_no_call_through() {
        let desk = Desk::default();
        assert!(desk.tools().is_empty());
        let turn = Turn {
            of: ConversationKey {
                road: Road::Chat,
                id: Uuid::nil(),
            },
            id: Uuid::nil(),
            by: AskedBy::Person,
            may: Reach::Act,
        };
        let call = ToolCall {
            name: "press".into(),
            arguments: serde_json::json!({ "app": "미리 알림" }),
        };
        let answer = desk.call(&turn, call, &Cancelled::default());
        assert!(answer.is_error);
        assert_eq!(answer.text, "not_picked");
    }

    #[test]
    fn the_door_and_the_desk_have_one_word_for_a_call_outside_a_turn() {
        assert_eq!(NO_TURN, Code::NoTurn.as_str());
    }
}
