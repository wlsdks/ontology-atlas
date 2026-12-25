//! One request for leave as Claude Code writes it for a hook, and its answer in the form Claude Code
//! reads (2.1.358; <https://code.claude.com/docs/en/hooks>).

use serde_json::{Map, Value, json};

use crate::asks::{Answer, Asked, Choice, Question};

/// What Claude is told where the person gave no reason.
const NO_REASON: &str = "The person refused this.";

/// A request as its hook reported it.
pub(crate) struct Request {
    input: Value,
    pub(crate) folder: Option<String>,
    pub(crate) what: Asked,
}

impl Request {
    /// None for what the person can answer on the terminal alone: another event, a request of an agent
    /// beside the main conversation, whose question Claude Code does not draw while a hook waits, or a
    /// form this does not know.
    pub(crate) fn read(reported: Value) -> Option<Self> {
        let Value::Object(mut reported) = reported else {
            return None;
        };
        if reported.get("hook_event_name")? != "PermissionRequest"
            || reported.contains_key("agent_id")
        {
            return None;
        }
        let tool = reported.get("tool_name")?.as_str()?.to_owned();
        let folder = reported.get("cwd").and_then(Value::as_str);
        let folder = folder.map(str::to_owned);
        let input = reported.remove("tool_input")?;
        let fields = input.as_object()?;
        let what = match tool.as_str() {
            "AskUserQuestion" => Asked::Choice {
                questions: questions(fields)?,
            },
            "ExitPlanMode" => Asked::Plan {
                plan: fields.get("plan")?.as_str()?.to_owned(),
            },
            _ => Asked::Leave {
                input: fields.clone(),
                tool,
            },
        };
        Some(Self {
            input,
            folder,
            what,
        })
    }

    /// The line the hook prints, which Claude Code reads. None where `answer` does not fit.
    pub(crate) fn line_for(&self, answer: &Answer) -> Option<String> {
        let decision = match (answer, &self.what) {
            (Answer::Refuse { reason }, _) => {
                let reason = Some(reason.trim()).filter(|reason| !reason.is_empty());
                json!({ "behavior": "deny", "message": reason.unwrap_or(NO_REASON) })
            }
            (Answer::AllowOnce, Asked::Leave { .. }) => json!({ "behavior": "allow" }),
            // Claude Code takes leave for these two only with their input beside it. Without the mode it goes
            // back to the one before the plan, which may let every edit through unasked.
            (Answer::AllowOnce, Asked::Plan { .. }) => json!({
                "behavior": "allow",
                "updatedInput": self.input,
                "updatedPermissions": [
                    { "type": "setMode", "mode": "default", "destination": "session" }
                ],
            }),
            (Answer::Choose { picked }, Asked::Choice { questions }) => {
                let mut input = self.input.clone();
                let answers = answers(questions, picked)?;
                input.as_object_mut()?.insert("answers".into(), answers);
                json!({ "behavior": "allow", "updatedInput": input })
            }
            _ => return None,
        };
        let told = json!({
            "hookSpecificOutput": { "hookEventName": "PermissionRequest", "decision": decision }
        });
        Some(format!("{told}\n"))
    }
}

fn answers(questions: &[Question], picked: &[Vec<String>]) -> Option<Value> {
    if questions.len() != picked.len() {
        return None;
    }
    let mut answers = Map::new();
    for (question, picked) in questions.iter().zip(picked) {
        let fits = match picked.len() {
            0 => false,
            1 => true,
            _ => question.takes_several,
        };
        if !fits || picked.iter().any(|one| one.trim().is_empty()) {
            return None;
        }
        answers.insert(question.text.clone(), picked.join(", ").into());
    }
    Some(answers.into())
}

fn questions(input: &Map<String, Value>) -> Option<Vec<Question>> {
    let asked = input.get("questions")?.as_array()?;
    let questions: Vec<Question> = asked.iter().map(question).collect::<Option<_>>()?;
    let is_told_apart = questions.iter().enumerate().all(|(at, one)| {
        let mut before = questions.iter().take(at);
        !before.any(|other| other.text == one.text)
    });
    (!questions.is_empty() && is_told_apart).then_some(questions)
}

fn question(asked: &Value) -> Option<Question> {
    let text = |of: &Value, name: &str| Some(of.get(name)?.as_str()?.to_owned());
    let options = asked.get("options")?.as_array()?.iter();
    let options = options.map(|option| {
        Some(Choice {
            label: text(option, "label")?,
            description: text(option, "description").unwrap_or_default(),
        })
    });
    Some(Question {
        text: text(asked, "question")?,
        header: text(asked, "header").unwrap_or_default(),
        takes_several: asked.get("multiSelect").and_then(Value::as_bool) == Some(true),
        options: options.collect::<Option<_>>()?,
    })
}

#[cfg(test)]
mod tests;
