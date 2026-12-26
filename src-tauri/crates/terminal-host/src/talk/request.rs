//! What a request for leave asks, and its answer in the form Claude Code reads (2.1.358;
//! <https://code.claude.com/docs/en/hooks>).

use std::sync::Arc;

use agent_talk::{AskedQuestion, Leave, Order, Wanted};
use serde_json::{Map, Value, json};

/// What Claude is told where the person gave no reason.
const NO_REASON: &str = "The person refused this.";

/// A request whose hook waits: with leave for some of them goes all they came with.
pub(super) struct AnswerForm {
    /// Only for what Claude Code takes leave for with its input beside it.
    pub(super) input: Map<String, Value>,
    pub(super) what: Arc<Wanted>,
    /// What Claude Code offered beside it, by the places the person was shown.
    pub(super) offered: Vec<Value>,
}

impl AnswerForm {
    pub(super) fn of(input: Map<String, Value>, what: Arc<Wanted>, offered: Vec<Value>) -> Self {
        let needs_input = matches!(*what, Wanted::Choice { .. } | Wanted::Plan { .. });
        let input = if needs_input { input } else { Map::new() };
        Self {
            input,
            what,
            offered,
        }
    }

    /// The line the hook prints, which Claude Code reads. None where the leave does not fit.
    pub(super) fn line<Noted>(&self, order: &Order<Noted>) -> Option<String> {
        let decision = match order {
            Order::Refuse { reason, .. } => {
                let reason = Some(reason.trim()).filter(|reason| !reason.is_empty());
                json!({ "behavior": "deny", "message": reason.unwrap_or(NO_REASON) })
            }
            Order::LetGo { leave, .. } => self.allow(leave)?,
        };
        Some(told(&decision))
    }

    fn allow(&self, leave: &Leave) -> Option<Value> {
        if !self.what.fits(leave, self.offered.len()) {
            return None;
        }
        Some(match (leave, &*self.what) {
            (Leave::Choice { picked }, Wanted::Choice { questions }) => {
                let mut input = self.input.clone();
                input.insert("answers".into(), answers(questions, picked));
                json!({ "behavior": "allow", "updatedInput": input })
            }
            // Claude Code takes leave for these two only with their input beside it. Without the mode it
            // goes back to the one before the plan, which may let every edit through unasked.
            (_, Wanted::Plan { .. }) => json!({
                "behavior": "allow",
                "updatedInput": self.input,
                "updatedPermissions": [
                    { "type": "setMode", "mode": "default", "destination": "session" }
                ],
            }),
            (Leave::AsOffered { offer }, _) => {
                let offered = self.offered.get(usize::from(*offer))?;
                json!({ "behavior": "allow", "updatedPermissions": [offered] })
            }
            _ => json!({ "behavior": "allow" }),
        })
    }
}

/// What the hook of a call prints before that goes, without the end of its line.
pub(super) fn told_before_a_call(decision: &str, reason: Option<String>) -> String {
    let mut told = json!({ "hookEventName": "PreToolUse", "permissionDecision": decision });
    if let (Some(told), Some(reason)) = (told.as_object_mut(), reason) {
        told.insert("permissionDecisionReason".into(), reason.into());
    }
    json!({ "hookSpecificOutput": told }).to_string()
}

fn told(decision: &Value) -> String {
    let told = json!({
        "hookSpecificOutput": { "hookEventName": "PermissionRequest", "decision": decision }
    });
    format!("{told}\n")
}

fn answers(questions: &[AskedQuestion], picked: &[Vec<String>]) -> Value {
    let answers = questions.iter().zip(picked);
    let answers = answers.map(|(question, picked)| (question.text.clone(), picked.join(", ")));
    answers
        .map(|(question, picked)| (question, picked.into()))
        .collect::<Map<_, _>>()
        .into()
}

#[cfg(test)]
mod tests;
