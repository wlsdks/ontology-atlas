//! One report of a hook as Codex writes it (`rust-v0.180.0`, `codex-rs/hooks/schema/generated`). What it holds
//! beside these fields is not read. No report tells words but the last ones of a turn.

use agent_talk::program::{By, Named, NamedSession, Report, Request, ToolCall};
use agent_talk::{Earlier, EndTells, Ended, KeptSession, SessionName, StepState};
use serde::Deserialize;
use serde_json::{Map, Value};

use super::step::makes_its_files;

/// Of a tool, an agent, a turn or a session. A longer one is a form this does not know.
const LONGEST_NAME: usize = 512;
const LONGEST_FILE: usize = 4 * 1024;

#[derive(Deserialize)]
#[serde(tag = "hook_event_name")]
enum Written {
    SessionStart {
        source: String,
    },
    UserPromptSubmit {
        prompt: String,
        turn_id: Option<String>,
    },
    PreToolUse(CallWritten),
    PostToolUse(CallWritten),
    PermissionRequest(CallWritten),
    Stop {
        last_assistant_message: Option<String>,
    },
    Interrupt {},
    SessionEnd {},
    #[serde(other)]
    Another,
}

#[derive(Deserialize)]
struct CallWritten {
    tool_name: String,
    /// A question names no call.
    tool_use_id: Option<String>,
    tool_input: Value,
    tool_response: Option<Value>,
    cwd: Option<String>,
    permission_mode: Option<String>,
}

#[derive(Default, Deserialize)]
struct Beside {
    agent_id: Option<String>,
    agent_type: Option<String>,
    session_id: Option<String>,
    transcript_path: Option<String>,
    model: Option<String>,
    hook_event_name: Option<String>,
    source: Option<String>,
}

fn named_well(name: Option<String>) -> Option<String> {
    name.filter(|name| name.len() <= LONGEST_NAME)
}

/// A helper has a file and a model of its own, which are not the conversation's. The mode is left out: Codex
/// works that field out for hooks of another program, and it says that nothing is asked where much is.
pub(super) fn named(written: &[u8]) -> Named {
    let beside: Beside = serde_json::from_slice(written).unwrap_or_default();
    if beside.agent_id.is_some() {
        return Named::default();
    }
    let holds_words = match beside.hook_event_name.as_deref() {
        Some("UserPromptSubmit") => true,
        Some("SessionStart") => matches!(
            beside.source.as_deref(),
            Some("resume" | "fork" | "compact")
        ),
        _ => false,
    };
    let name = named_well(beside.session_id);
    let file = beside.transcript_path;
    let file = file.filter(|file| file.len() <= LONGEST_FILE);
    Named {
        mode: None,
        model: named_well(beside.model),
        session: name
            .and_then(|name| SessionName::read(&name))
            .map(|name| NamedSession {
                kept: KeptSession {
                    name,
                    file: file.map(Into::into),
                },
                holds_words,
            }),
    }
}

pub(super) fn report(written: &[u8]) -> Option<Report> {
    let beside: Beside = serde_json::from_slice(written).ok()?;
    let by = By {
        agent_type: beside.agent_type.filter(|_| beside.agent_id.is_some()),
        agent_id: beside.agent_id,
    };
    let is_of_a_helper = by.agent_id.is_some();
    Some(match serde_json::from_slice(written).ok()? {
        Written::PreToolUse(call) => Report::CallBegins(call.told(by)?),
        // What failed comes in the same report, and is told by the file alone.
        Written::PostToolUse(call) => Report::CallEnded(call.told(by)?, StepState::Done),
        Written::PermissionRequest(call) => Report::Asks(Request {
            is_of_the_run: is_of_a_server(&call.tool_name),
            of_call: call.command_alone(),
            input: call.input(),
            tool: call.tool_name,
            folder: call.cwd,
            offers: Vec::new(),
            by,
        }),
        // It has turns and an end of its own.
        _ if is_of_a_helper => Report::Another,
        Written::SessionStart { source } => Report::Opened {
            earlier: match source.as_str() {
                "resume" | "fork" => Earlier::NotHeard,
                _ => Earlier::Nothing,
            },
        },
        Written::UserPromptSubmit { prompt, turn_id } => Report::Prompt {
            text: prompt,
            turn: named_well(turn_id),
        },
        Written::Stop {
            last_assistant_message,
        } => Report::Rests {
            how: Ended::Whole,
            last: last_assistant_message,
            left_running: None,
        },
        Written::Interrupt {} => Report::Interrupted,
        Written::SessionEnd {} => Report::Ends,
        Written::Another => Report::Another,
    })
}

impl CallWritten {
    fn input(&self) -> Map<String, Value> {
        self.tool_input.as_object().cloned().unwrap_or_default()
    }

    /// A question about a command says why it is asked beside it, which its call does not.
    fn command_alone(&self) -> Option<Map<String, Value>> {
        let command = self.tool_input.get("command")?.clone();
        Some(Map::from_iter([("command".to_owned(), command)]))
    }

    fn told(self, by: By) -> Option<ToolCall> {
        let input = self.input();
        let made_its_files = makes_its_files(&self.tool_name, &input);
        Some(ToolCall {
            input,
            id: named_well(self.tool_use_id)?,
            returned: self.tool_response.map(as_read),
            // A command that failed comes in the same report.
            end_tells: EndTells::NotHowItWent,
            made_its_files,
            wrote: None,
            mode: named_well(self.permission_mode),
            folder: self.cwd,
            server_from: None,
            is_of_the_run: is_of_a_server(&self.tool_name),
            tool: named_well(Some(self.tool_name))?,
            by,
        })
    }
}

/// Codex does not say where a server was set up. Atlas gives its own a name that no other has.
fn is_of_a_server(tool: &str) -> bool {
    tool.starts_with("mcp__")
}

/// What a tool gave back, as a person would read it.
pub(super) fn as_read(response: Value) -> String {
    if let Value::String(text) = response {
        return text;
    }
    let parts = response.get("content").and_then(Value::as_array);
    let texts = parts.into_iter().flatten();
    let texts = texts.filter_map(|part| part.get("text")?.as_str());
    let texts: Vec<&str> = texts.collect();
    if texts.is_empty() {
        response.to_string()
    } else {
        texts.join("\n")
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn told(event: &str, beside: &Value) -> Vec<u8> {
        let mut report = json!({
            "hook_event_name": event, "session_id": "0199a2f3-1", "turn_id": "t1",
            "transcript_path": "/home/me/.codex/sessions/2026/12/27/rollout-1-0199a2f3-1.jsonl",
            "cwd": "/work", "model": "gpt-5.6", "permission_mode": "bypassPermissions",
        });
        let fields = report.as_object_mut().unwrap();
        fields.extend(beside.as_object().unwrap().clone());
        serde_json::to_vec(&report).unwrap()
    }

    #[test]
    fn a_helper_names_neither_the_conversation_nor_its_turns() {
        let helper = json!({ "agent_id": "h1", "agent_type": "worker", "prompt": "count" });
        let written = told("UserPromptSubmit", &helper);
        assert!(named(&written).session.is_none() && named(&written).model.is_none());
        assert!(matches!(report(&written), Some(Report::Another)));
        let call = json!({
            "agent_id": "h1", "tool_name": "Bash", "tool_use_id": "c1", "tool_input": { "command": "ls" },
        });
        let Some(Report::CallBegins(call)) = report(&told("PreToolUse", &call)) else {
            panic!("its calls are told");
        };
        assert_eq!(call.by.agent_id.as_deref(), Some("h1"));
        assert_eq!(call.mode.as_deref(), Some("bypassPermissions"));
    }

    #[test]
    fn a_mode_that_codex_made_up_for_others_is_not_told_of_the_conversation() {
        let named = named(&told("UserPromptSubmit", &json!({ "prompt": "look" })));
        assert_eq!(named.mode, None);
        let session = named.session.unwrap();
        assert!(session.holds_words && session.kept.file.is_some());
    }

    #[test]
    fn what_a_tool_gave_back_is_its_text_in_either_form() {
        let read = |response| as_read(response);
        assert_eq!(read(json!("a\nb")), "a\nb");
        let of_a_server = json!({ "content": [{ "type": "text", "text": "a" }, { "type": "text", "text": "b" }] });
        assert_eq!(read(of_a_server), "a\nb");
        assert_eq!(read(json!({ "a": 1 })), "{\"a\":1}");
    }
}
