//! The answers of Atlas in the form Claude Code reads (2.1.358; <https://code.claude.com/docs/en/hooks>).

use agent_talk::program::{Answering, Decision};
use agent_talk::{AskedQuestion, Leave, Wanted};
use serde_json::{Map, Value, json};

/// What Claude is told of a refusal. It stands in the file it keeps of the conversation, where only these
/// words tell that a call was refused and did not fail.
const REFUSED: &str = "The person refused this";
/// Claude Code's own words for a No in its terminal.
const REFUSED_THERE: [&str; 2] = [
    "The user doesn't want to proceed with this tool use.",
    "The user doesn't want to take this action right now.",
];

fn refusal(reason: Option<&str>) -> String {
    match reason {
        Some(reason) => format!("{REFUSED}: {reason}"),
        None => format!("{REFUSED}."),
    }
}

#[derive(Clone, Copy)]
pub(super) struct PersonsRefusal<'a> {
    /// As far as they said it to Atlas.
    pub(super) reason: Option<&'a str>,
}

/// Of what a call that did not go through gave back: whether the person refused it.
pub(super) fn refused_by_the_person(gave_back: &str) -> Option<PersonsRefusal<'_>> {
    if let Some(rest) = gave_back.strip_prefix(REFUSED) {
        let reason = rest.strip_prefix(": ");
        return (reason.is_some() || rest == ".").then_some(PersonsRefusal { reason });
    }
    let is_no = REFUSED_THERE.iter().any(|no| gave_back.starts_with(no));
    is_no.then_some(PersonsRefusal { reason: None })
}

pub(super) fn answer(asked: &Answering<'_>, decision: &Decision<'_>) -> Option<String> {
    let decision = match decision {
        Decision::Refuse { reason } => {
            json!({ "behavior": "deny", "message": refusal(*reason) })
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
