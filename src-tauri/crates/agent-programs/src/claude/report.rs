//! One report of a hook as Claude Code writes it (2.1.358; <https://code.claude.com/docs/en/hooks>).
//! What it holds beside these fields is not read.

use agent_talk::program::{By, Named, NamedSession, Report, Request, ToolCall, Wrote, WroteOver};
use agent_talk::{
    Earlier, EndTells, Ended, FailedBy, KeptSession, PartPlace, RunsOn, SessionName, StepState,
};
use serde::Deserialize;
use serde_json::{Map, Value};

use super::offers::offers;
use super::tool_words::{end_tells, returned};

/// Of a tool, an agent, a turn or a message. A longer one is a form this does not know.
const LONGEST_NAME: usize = 512;
const LONGEST_FOLDER: usize = 4 * 1024;

#[derive(Deserialize)]
#[serde(tag = "hook_event_name")]
enum Written {
    SessionStart {
        source: Option<String>,
    },
    UserPromptSubmit {
        prompt: String,
    },
    MessageDisplay {
        turn_id: String,
        message_id: String,
        index: u32,
        r#final: bool,
        delta: String,
    },
    PreToolUse(CallWritten),
    PostToolUse(CallWritten),
    PostToolUseFailure(CallWritten),
    /// Of the mode in which Claude Code decides by itself. No other refusal is told by a hook.
    PermissionDenied(CallWritten),
    PermissionRequest(RequestWritten),
    Notification {
        notification_type: Option<String>,
    },
    Stop {
        last_assistant_message: Option<String>,
        background_tasks: Option<Vec<Value>>,
    },
    /// Its `last_assistant_message` is the text of the failure, and no words of the agent.
    StopFailure {
        error: Option<String>,
    },
    Interrupt {},
    SessionEnd {},
}

pub(super) fn named(written: &[u8]) -> Named {
    #[derive(Deserialize)]
    struct Beside {
        permission_mode: Option<Value>,
        model: Option<Value>,
        session_id: Option<Value>,
        transcript_path: Option<Value>,
        hook_event_name: Option<Value>,
        source: Option<Value>,
        agent_id: Option<Value>,
    }
    let beside: Option<Beside> = serde_json::from_slice(written).ok();
    let name = |value: Option<Value>| match value {
        Some(Value::String(name)) if name.len() <= LONGEST_NAME => Some(name),
        _ => None,
    };
    let Some(beside) = beside else {
        return Named::default();
    };
    // A helper runs with a model and a mode of its own, which are not the conversation's.
    let is_of_a_helper = beside.agent_id.is_some();
    let of_the_talk = |value| name(value).filter(|_| !is_of_a_helper);
    let event = name(beside.hook_event_name);
    let source = name(beside.source);
    let holds_words = match event.as_deref() {
        Some("UserPromptSubmit") => true,
        Some("SessionStart") => {
            matches!(source.as_deref(), Some("resume" | "fork" | "compact"))
        }
        _ => false,
    };
    let session = name(beside.session_id).and_then(|name| SessionName::read(&name));
    let file = match beside.transcript_path {
        Some(Value::String(file)) if file.len() <= LONGEST_FOLDER => Some(file.into()),
        _ => None,
    };
    let session = session.map(|name| KeptSession { name, file });
    Named {
        mode: of_the_talk(beside.permission_mode),
        model: of_the_talk(beside.model),
        session: session.map(|kept| NamedSession { kept, holds_words }),
    }
}
#[derive(Deserialize)]
struct CallWritten {
    tool_use_id: String,
    tool_name: String,
    tool_input: Map<String, Value>,
    tool_response: Option<Value>,
    error: Option<String>,
    /// Of one that was denied.
    reason: Option<String>,
    is_interrupt: Option<bool>,
    permission_mode: Option<String>,
    cwd: Option<String>,
    mcp_server: Option<ServerOfTool>,
    #[serde(flatten)]
    by: ByWritten,
}

impl CallWritten {
    fn told(self) -> ToolCall {
        let server = self.mcp_server.as_ref();
        let response = self.tool_response.as_ref();
        let wrote = response.and_then(|response| wrote(&self.tool_name, response));
        ToolCall {
            made_its_files: matches!(&wrote, Some(wrote) if matches!(wrote.over, WroteOver::NoFile)),
            wrote,
            id: self.tool_use_id,
            tool: self.tool_name,
            input: self.tool_input,
            end_tells: response.map_or(EndTells::HowItWent, end_tells),
            returned: self.error.or_else(|| self.tool_response.map(returned)),
            mode: self.permission_mode,
            folder: self.cwd,
            server_from: server.and_then(ServerOfTool::from).map(str::to_owned),
            is_of_the_run: server.is_some_and(ServerOfTool::is_handed_to_the_run),
            by: self.by.told(),
        }
    }
}

/// By the forms its reference gives of what each tool answers. Of a text above some size it gives no more
/// than that there was one.
fn wrote(tool: &str, response: &Value) -> Option<Wrote> {
    let text = |name: &str| {
        response
            .get(name)
            .and_then(Value::as_str)
            .map(str::to_owned)
    };
    let (before, leaves) = match tool {
        "Write" => {
            response.get("type")?;
            (text("originalFile"), text("content"))
        }
        "Edit" | "MultiEdit" => {
            response.get("originalFile")?;
            (text("originalFile"), None)
        }
        "NotebookEdit" => (Some(text("original_file")?), Some(text("updated_file")?)),
        _ => return None,
    };
    let over = match before {
        Some(text) => WroteOver::Text(text),
        None if response.get("type").and_then(Value::as_str) == Some("create") => WroteOver::NoFile,
        None => WroteOver::NotSaid,
    };
    Some(Wrote { over, leaves })
}

/// Of a tool that a server brought. A form this does not know says nothing of where it is from.
#[derive(Deserialize)]
#[serde(transparent)]
struct ServerOfTool(Value);

/// Where a server is from that was handed to the run alone.
const HANDED_TO_THE_RUN: &str = "dynamic";

impl ServerOfTool {
    /// Where it was set up.
    fn from(&self) -> Option<&str> {
        self.0.get("source")?.as_str()
    }

    fn is_handed_to_the_run(&self) -> bool {
        self.from() == Some(HANDED_TO_THE_RUN)
    }
}

/// Of a call whose report cannot be read: what a look at its bytes still tells.
pub(super) fn call_in(head: &[u8], tail: &[u8]) -> Option<ToolCall> {
    let named = |name: &str| first_named(head, name).or_else(|| last_named(tail, name));
    let agent_id = named("agent_id");
    Some(ToolCall {
        // It stands behind what the tool is given.
        id: last_named(tail, "tool_use_id").or_else(|| last_named(head, "tool_use_id"))?,
        tool: named("tool_name")?,
        input: Map::new(),
        returned: None,
        end_tells: EndTells::NotHowItWent,
        made_its_files: false,
        wrote: None,
        mode: None,
        folder: None,
        server_from: None,
        is_of_the_run: false,
        by: By {
            agent_type: agent_id.as_ref().and_then(|_| named("agent_type")),
            agent_id,
        },
    })
}

/// In a text of JSON its quotes are escaped, so no text a tool is given can pass for a name of the report.
fn first_named(written: &[u8], name: &str) -> Option<String> {
    let asked = format!("\"{name}\":\"");
    let mut places = written.windows(asked.len());
    let place = places.position(|part| part == asked.as_bytes())?;
    value_at(written, place + asked.len())
}

fn last_named(written: &[u8], name: &str) -> Option<String> {
    let asked = format!("\"{name}\":\"");
    let mut places = written.windows(asked.len());
    let place = places.rposition(|part| part == asked.as_bytes())?;
    value_at(written, place + asked.len())
}

fn value_at(written: &[u8], place: usize) -> Option<String> {
    let rest = written.get(place..)?;
    let end = rest
        .iter()
        .take(LONGEST_NAME + 1)
        .position(|byte| *byte == b'"')?;
    let value = str::from_utf8(rest.get(..end)?).ok()?;
    (!value.contains('\\')).then(|| value.to_owned())
}

/// The list is there and empty when nothing goes on.
fn left_running(tasks: Option<&[Value]>) -> RunsOn {
    match tasks {
        Some([]) => RunsOn::Nothing,
        _ => RunsOn::MayBe,
    }
}

#[derive(Deserialize)]
struct RequestWritten {
    tool_name: String,
    tool_input: Map<String, Value>,
    /// The folder Claude Code works in.
    cwd: Option<String>,
    mcp_server: Option<ServerOfTool>,
    #[serde(default)]
    permission_suggestions: Option<Value>,
    #[serde(flatten)]
    by: ByWritten,
}

impl RequestWritten {
    fn told(self) -> Request {
        let server = self.mcp_server.as_ref();
        Request {
            of_call: None,
            tool: self.tool_name,
            input: self.tool_input,
            folder: self.cwd,
            is_of_the_run: server.is_some_and(ServerOfTool::is_handed_to_the_run),
            offers: match self.permission_suggestions {
                Some(Value::Array(suggested)) => offers(suggested),
                _ => Vec::new(),
            },
            by: self.by.told(),
        }
    }
}

/// Both are there only for an agent beside the main conversation.
#[derive(Deserialize)]
struct ByWritten {
    agent_id: Option<String>,
    agent_type: Option<String>,
}

impl ByWritten {
    fn names(&self) -> [Option<&str>; 2] {
        [self.agent_id.as_deref(), self.agent_type.as_deref()]
    }

    fn told(self) -> By {
        By {
            agent_id: self.agent_id,
            agent_type: self.agent_type,
        }
    }
}

pub(super) fn report(written: &[u8]) -> Option<Report> {
    let report: Written = serde_json::from_slice(written).ok()?;
    report.is_known().then(|| report.told())
}

impl Written {
    /// Whether its names and folders are no longer than such ones are.
    fn is_known(&self) -> bool {
        let folder = match self {
            Self::PermissionRequest(request) => request.cwd.as_deref(),
            Self::PreToolUse(tool) => tool.cwd.as_deref(),
            _ => None,
        };
        let names = self.names();
        let mut names = names.iter().flatten();
        names.all(|name| name.len() <= LONGEST_NAME)
            && folder.is_none_or(|folder| folder.len() <= LONGEST_FOLDER)
    }

    fn told(self) -> Report {
        match self {
            Self::SessionStart { source } => Report::Opened {
                earlier: match source.as_deref() {
                    Some("resume" | "fork") => Earlier::NotHeard,
                    _ => Earlier::Nothing,
                },
            },
            Self::UserPromptSubmit { prompt } => Report::Prompt {
                text: prompt,
                turn: None,
            },
            Self::MessageDisplay {
                turn_id,
                message_id,
                index,
                r#final,
                delta,
            } => Report::Words {
                turn: turn_id,
                message: message_id,
                number: index,
                place: if r#final {
                    PartPlace::Last
                } else {
                    PartPlace::Within
                },
                text: delta,
            },
            Self::PreToolUse(tool) => Report::CallBegins(tool.told()),
            Self::PostToolUse(tool) => Report::CallEnded(tool.told(), StepState::Done),
            Self::PostToolUseFailure(tool) => {
                let state = match tool.is_interrupt {
                    Some(true) => StepState::Stopped,
                    _ => StepState::Failed,
                };
                Report::CallEnded(tool.told(), state)
            }
            // Claude goes on without it, so its reason stands where that of a failure does.
            Self::PermissionDenied(mut tool) => {
                tool.error = tool.reason.take();
                Report::CallRefused(ToolCall {
                    end_tells: EndTells::ItNeverRan,
                    made_its_files: false,
                    ..tool.told()
                })
            }
            Self::PermissionRequest(request) => Report::Asks(request.told()),
            Self::Notification { notification_type } => match notification_type.as_deref() {
                Some("permission_prompt" | "agent_needs_input" | "elicitation_dialog") => {
                    Report::AsksInTheTerminal
                }
                Some("idle_prompt") => Report::WaitsForAMessage,
                _ => Report::Another,
            },
            Self::Stop {
                last_assistant_message,
                background_tasks,
            } => Report::Rests {
                how: Ended::Whole,
                last: last_assistant_message,
                left_running: Some(left_running(background_tasks.as_deref())),
            },
            Self::StopFailure { error } => Report::Rests {
                how: Ended::Failed {
                    by: error.as_deref().map_or(FailedBy::Unknown, failed_by),
                },
                last: None,
                left_running: None,
            },
            Self::Interrupt {} => Report::Interrupted,
            Self::SessionEnd {} => Report::Ends,
        }
    }

    /// Those that are kept as they are.
    fn names(&self) -> [Option<&str>; 4] {
        match self {
            Self::MessageDisplay {
                turn_id,
                message_id,
                ..
            } => [Some(turn_id), Some(message_id), None, None],
            Self::PreToolUse(tool)
            | Self::PostToolUse(tool)
            | Self::PostToolUseFailure(tool)
            | Self::PermissionDenied(tool) => {
                let [id, name] = tool.by.names();
                [Some(&tool.tool_use_id), Some(&tool.tool_name), id, name]
            }
            Self::PermissionRequest(request) => {
                let [id, name] = request.by.names();
                [Some(&request.tool_name), None, id, name]
            }
            _ => [None; 4],
        }
    }
}

pub(super) fn failed_by(error: &str) -> FailedBy {
    match error {
        "rate_limit" => FailedBy::RateLimit,
        "authentication_failed" => FailedBy::SignIn,
        "oauth_org_not_allowed" => FailedBy::NotAllowed,
        "account_on_hold" => FailedBy::AccountOnHold,
        "billing_error" => FailedBy::Billing,
        "invalid_request" => FailedBy::Request,
        "model_not_found" => FailedBy::NoSuchModel,
        "server_error" => FailedBy::Server,
        "max_output_tokens" => FailedBy::TooLong,
        "cloud_credential_error" => FailedBy::CloudSignIn,
        _ => FailedBy::Unknown,
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    /// The text written over, or a word for what is said in its place, and what was left.
    fn told(tool: &str, response: &Value) -> Option<(String, Option<String>)> {
        let Wrote { over, leaves } = wrote(tool, response)?;
        let over = match over {
            WroteOver::NoFile => "no file".to_owned(),
            WroteOver::NotSaid => "not said".to_owned(),
            WroteOver::Text(text) => format!("over {text}"),
        };
        Some((over, leaves))
    }

    #[test]
    fn a_write_is_told_with_the_texts_its_answer_gives_and_no_more() {
        let made = json!({ "type": "create", "content": "b", "originalFile": null });
        let update = json!({ "type": "update", "content": "b", "originalFile": "a" });
        let above_the_size = json!({ "type": "update", "content": "b", "originalFile": null });
        let book = json!({ "original_file": "a", "updated_file": "b" });
        let left = || Some("b".to_owned());
        for (tool, response, expected) in [
            ("Write", &made, Some(("no file", left()))),
            ("Write", &update, Some(("over a", left()))),
            ("Write", &above_the_size, Some(("not said", left()))),
            (
                "Edit",
                &json!({ "originalFile": "a" }),
                Some(("over a", None)),
            ),
            (
                "Edit",
                &json!({ "originalFile": null }),
                Some(("not said", None)),
            ),
            ("NotebookEdit", &book, Some(("over a", left()))),
            ("Write", &json!("done"), None),
            ("Edit", &json!({}), None),
            ("NotebookEdit", &json!({ "original_file": "a" }), None),
            ("Bash", &update, None),
        ] {
            let expected = expected.map(|(over, leaves)| (over.to_owned(), leaves));
            assert_eq!(told(tool, response), expected, "{tool}: {response}");
        }
    }

    fn end_of(event: &str, beside: &Value) -> EndTells {
        let mut written = json!({
            "hook_event_name": event, "tool_use_id": "a", "tool_name": "Bash",
            "tool_input": { "command": "pnpm test" },
        });
        let fields = beside.as_object().unwrap().clone();
        written.as_object_mut().unwrap().extend(fields);
        match report(written.to_string().as_bytes()) {
            Some(Report::CallEnded(call, _) | Report::CallRefused(call)) => call.end_tells,
            _ => panic!("{written} ends no call"),
        }
    }

    #[test]
    fn a_command_that_goes_on_or_was_cut_short_does_not_end_as_one_that_went_well() {
        let answered = |more: Value| {
            let mut answer = json!({ "stdout": "", "stderr": "", "interrupted": false });
            let more = more.as_object().unwrap().clone();
            answer.as_object_mut().unwrap().extend(more);
            end_of("PostToolUse", &json!({ "tool_response": answer }))
        };
        assert_eq!(answered(json!({})), EndTells::HowItWent);
        assert_eq!(
            answered(json!({ "backgroundTaskId": "b1" })),
            EndTells::ItStillRuns
        );
        assert_eq!(
            answered(json!({ "backgroundedByUser": true })),
            EndTells::ItStillRuns
        );
        assert_eq!(
            answered(json!({ "interrupted": true })),
            EndTells::ItWasCutShort
        );
        assert_eq!(
            answered(json!({ "timedOutAfterMs": 120_000 })),
            EndTells::ItWasCutShort
        );
        let none_found = json!({ "returnCodeInterpretation": "No matches found" });
        assert_eq!(answered(none_found), EndTells::NotHowItWent);
    }

    #[test]
    fn a_command_that_was_denied_never_ran() {
        let denied = json!({ "reason": "not allowed" });
        assert_eq!(end_of("PermissionDenied", &denied), EndTells::ItNeverRan);
    }
}
