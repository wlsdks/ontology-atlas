//! The answers of Atlas in the form Claude Code reads (2.1.358; <https://code.claude.com/docs/en/hooks>).

use agent_talk::program::{Answering, Decision};
use agent_talk::{AskedQuestion, Leave, Wanted};
use serde_json::{Map, Value, json};

/// What Claude is told where the person gave no reason.
const NO_REASON: &str = "The person refused this.";

pub(super) fn answer(asked: &Answering<'_>, decision: &Decision<'_>) -> Option<String> {
    let decision = match decision {
        Decision::Refuse { reason } => {
            json!({ "behavior": "deny", "message": reason.unwrap_or(NO_REASON) })
        }
        Decision::LetGo(leave) => allow(asked, leave)?,
    };
    let told = json!({
        "hookSpecificOutput": { "hookEventName": "PermissionRequest", "decision": decision }
    });
    Some(told.to_string())
}

fn allow(asked: &Answering<'_>, leave: &Leave) -> Option<Value> {
    Some(match (leave, asked.what) {
        (Leave::Choice { picked }, Wanted::Choice { questions }) => {
            let mut input = asked.input.clone();
            input.insert("answers".into(), answers(questions, picked));
            json!({ "behavior": "allow", "updatedInput": input })
        }
        // Claude Code takes leave for these two only with their input beside it. Without the mode it
        // goes back to the one before the plan, which may let every edit through unasked.
        (_, Wanted::Plan { .. }) => json!({
            "behavior": "allow",
            "updatedInput": asked.input,
            "updatedPermissions": [
                { "type": "setMode", "mode": "default", "destination": "session" }
            ],
        }),
        (Leave::AsOffered { offer }, _) => {
            let offered = asked.offered.get(usize::from(*offer))?;
            json!({ "behavior": "allow", "updatedPermissions": [offered] })
        }
        _ => json!({ "behavior": "allow" }),
    })
}

fn answers(questions: &[AskedQuestion], picked: &[Vec<String>]) -> Value {
    let answers = questions.iter().zip(picked);
    let answers = answers.map(|(question, picked)| (question.text.clone(), picked.join(", ")));
    answers
        .map(|(question, picked)| (question, picked.into()))
        .collect::<Map<_, _>>()
        .into()
}

/// What the hook of a call prints before that goes.
pub(super) fn before_a_call(decision: &str, reason: Option<&str>) -> String {
    let mut told = json!({ "hookEventName": "PreToolUse", "permissionDecision": decision });
    if let (Some(told), Some(reason)) = (told.as_object_mut(), reason) {
        told.insert("permissionDecisionReason".into(), reason.into());
    }
    json!({ "hookSpecificOutput": told }).to_string()
}
