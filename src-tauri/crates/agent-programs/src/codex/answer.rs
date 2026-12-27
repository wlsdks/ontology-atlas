//! The answers of Atlas in the form Codex reads (`rust-v0.180.0`, `codex-rs/hooks/schema/generated`).

use agent_talk::Leave;
use agent_talk::program::Decision;
use serde_json::json;

/// What Codex is told where the person gave no reason. It takes no refusal without one.
const NO_REASON: &str = "The person refused this.";

/// Codex takes yes or no for the one call. It offers nothing beside it, and what it knows for later it writes
/// only for a press in its own question.
pub(super) fn answer(decision: &Decision<'_>) -> Option<String> {
    let decision = match decision {
        Decision::Refuse { reason } => {
            json!({ "behavior": "deny", "message": reason.unwrap_or(NO_REASON) })
        }
        Decision::LetGo(Leave::Once) => json!({ "behavior": "allow" }),
        Decision::LetGo(Leave::AsOffered { .. } | Leave::Choice { .. }) => return None,
    };
    let told = json!({
        "hookSpecificOutput": { "hookEventName": "PermissionRequest", "decision": decision }
    });
    Some(told.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_leave_for_more_than_the_one_call_is_no_answer_to_codex() {
        for leave in [
            Leave::AsOffered { offer: 0 },
            Leave::Choice { picked: Vec::new() },
        ] {
            assert_eq!(answer(&Decision::LetGo(&leave)), None);
        }
    }

    #[test]
    fn a_refusal_without_a_reason_is_given_one() {
        let refusal = answer(&Decision::Refuse { reason: None });
        assert!(refusal.is_some_and(|told| told.contains(NO_REASON)));
    }
}
