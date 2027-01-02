//! One line of the file that Codex keeps of a conversation, as its source writes it at `rust-v0.180.0`
//! (`codex-rs/rollout/src/policy.rs` says which lines are kept, `codex-rs/protocol/src/items.rs` their form).
//! The form is Codex's own and may change with any version, so a line this does not know says nothing.
//!
//! A conversation has one of two forms from its first line on: the later one keeps each thing whole and names
//! its turn, the one before it keeps the words of both sides alone.

use std::path::PathBuf;

use agent_talk::{Ended, FailedBy, SaidAt, StepState};
use atlas_contract::Moment;
use serde::Deserialize;
use serde_json::{Map, Value, json};

use super::script::commands_of;
use super::step::PATCH;

pub(super) struct Line {
    pub(super) at: SaidAt,
    pub(super) holds: Holds,
}

pub(super) enum Holds {
    /// Its first one.
    Begins {
        session: String,
        /// `false` where it goes on from another conversation, whose words stand in another file.
        is_whole: bool,
        folder: Option<PathBuf>,
        is_a_persons: bool,
    },
    TurnBegins {
        turn: String,
    },
    TurnOver {
        turn: Option<String>,
        how: Ended,
    },
    /// The person went back before the last of their messages.
    WentBack {
        turns: usize,
    },
    Person {
        text: String,
    },
    /// All of one message. Only the later form names both.
    Words {
        turn: Option<String>,
        message: Option<String>,
        text: String,
    },
    Call(Box<Call>),
    /// A command is to run. What became of it stands in the file only once it is over.
    CommandBegins {
        id: String,
        command: String,
    },
    /// A script of these commands is to run. Codex names each of them anew once it is over.
    ScriptBegins {
        id: String,
        commands: Vec<String>,
    },
    /// A call gave something back that names no command that goes on or was stopped.
    Answered {
        id: String,
    },
}

/// One that is over.
pub(super) struct Call {
    pub(super) id: String,
    /// As a hook names it.
    pub(super) tool: String,
    pub(super) input: Map<String, Value>,
    pub(super) state: StepState,
    pub(super) returned: Option<String>,
}

#[derive(Deserialize)]
struct Written {
    timestamp: String,
    r#type: String,
    payload: Value,
}

#[derive(Deserialize)]
struct SessionMeta {
    id: String,
    forked_from_id: Option<Value>,
    history_base: Option<Value>,
    cwd: Option<PathBuf>,
    parent_thread_id: Option<Value>,
    #[serde(default)]
    source: Value,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum Event {
    #[serde(alias = "turn_started")]
    TaskStarted {
        turn_id: String,
    },
    #[serde(alias = "turn_complete")]
    TaskComplete {
        turn_id: String,
        error: Option<Fault>,
    },
    TurnAborted {
        turn_id: Option<String>,
    },
    ThreadRolledBack {
        num_turns: usize,
    },
    UserMessage {
        message: String,
    },
    AgentMessage {
        message: String,
    },
    ItemCompleted {
        turn_id: String,
        item: Item,
    },
    #[serde(other)]
    Another,
}

/// What the model asked for and was given, which stands beside the events.
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum Response {
    FunctionCall {
        name: String,
        arguments: String,
        call_id: String,
    },
    FunctionCallOutput {
        call_id: String,
        output: Value,
    },
    CustomToolCall {
        name: String,
        input: String,
        call_id: String,
    },
    CustomToolCallOutput {
        call_id: String,
        output: Value,
    },
    #[serde(other)]
    Another,
}

#[derive(Deserialize)]
struct CommandGiven {
    cmd: String,
}

#[derive(Deserialize)]
struct Fault {
    codex_error_info: Option<Value>,
}

#[derive(Deserialize)]
#[serde(tag = "type")]
enum Item {
    UserMessage {
        content: Vec<Value>,
    },
    AgentMessage {
        id: String,
        content: Vec<Value>,
    },
    CommandExecution {
        id: String,
        command: Vec<String>,
        status: String,
        aggregated_output: Option<String>,
    },
    FileChange {
        id: String,
        changes: Map<String, Value>,
        status: Option<String>,
        stdout: Option<String>,
        stderr: Option<String>,
    },
    McpToolCall {
        id: String,
        server: String,
        tool: String,
        arguments: Value,
        status: String,
        result: Option<Value>,
        error: Option<Value>,
    },
    #[serde(other)]
    Another,
}

pub(super) fn read(line: &[u8]) -> Option<Line> {
    let Written {
        timestamp,
        r#type,
        payload,
    } = serde_json::from_slice(line).ok()?;
    let at = Moment::parse(&timestamp)?;
    let at = u64::try_from(at.epoch_ms()).ok()?.checked_mul(1_000)?;
    let holds = match r#type.as_str() {
        "session_meta" => {
            let meta: SessionMeta = serde_json::from_value(payload).ok()?;
            Holds::Begins {
                session: meta.id,
                is_whole: meta.forked_from_id.is_none() && meta.history_base.is_none(),
                folder: meta.cwd,
                is_a_persons: meta.parent_thread_id.is_none() && meta.source == "cli",
            }
        }
        "event_msg" => of_an_event(serde_json::from_value(payload).ok()?)?,
        "response_item" => of_a_response(serde_json::from_value(payload).ok()?)?,
        _ => return None,
    };
    Some(Line {
        at: SaidAt::epoch_micros(at),
        holds,
    })
}

const RUNS_A_COMMAND: &str = "exec_command";
/// In what a call gave back whose command goes on after it, and in that of one the person stopped.
const OF_A_COMMAND_LEFT: [&str; 2] = ["Process running with session ID", "aborted by user"];

const RUNS_A_SCRIPT: &str = "exec";
/// Of a script that ended at a fault, whose commands without an end most likely never began.
const SCRIPT_FAILED: &str = "Script failed";
const BLOCKED: &str = "blocked by PreToolUse hook";

fn of_a_response(response: Response) -> Option<Holds> {
    match response {
        Response::FunctionCall {
            name,
            arguments,
            call_id,
        } if name == RUNS_A_COMMAND => {
            let given: CommandGiven = serde_json::from_str(&arguments).ok()?;
            Some(Holds::CommandBegins {
                id: call_id,
                command: given.cmd,
            })
        }
        Response::FunctionCallOutput { call_id, output } => {
            let returned = given_back(&output);
            let is_left = OF_A_COMMAND_LEFT.iter().any(|mark| returned.contains(mark));
            (!is_left).then_some(Holds::Answered { id: call_id })
        }
        Response::CustomToolCall {
            name,
            input,
            call_id,
        } if name == RUNS_A_SCRIPT => {
            let commands = commands_of(&input);
            (!commands.is_empty()).then_some(Holds::ScriptBegins {
                id: call_id,
                commands,
            })
        }
        Response::CustomToolCallOutput { call_id, output } => {
            let returned = given_back(&output);
            let ran_not = returned.starts_with(SCRIPT_FAILED) || returned.contains(BLOCKED);
            ran_not.then_some(Holds::Answered { id: call_id })
        }
        Response::FunctionCall { .. } | Response::CustomToolCall { .. } | Response::Another => None,
    }
}

fn given_back(output: &Value) -> String {
    output.as_str().map_or_else(
        || texts(output.as_array().map_or(&[], Vec::as_slice)),
        str::to_owned,
    )
}

fn of_an_event(event: Event) -> Option<Holds> {
    Some(match event {
        Event::TaskStarted { turn_id } => Holds::TurnBegins { turn: turn_id },
        Event::TaskComplete { turn_id, error } => Holds::TurnOver {
            turn: Some(turn_id),
            how: error.map_or(Ended::Whole, |fault| Ended::Failed {
                by: failed_by(fault.codex_error_info.as_ref()),
            }),
        },
        Event::TurnAborted { turn_id } => Holds::TurnOver {
            turn: turn_id,
            how: Ended::Stopped,
        },
        Event::ThreadRolledBack { num_turns } => Holds::WentBack { turns: num_turns },
        Event::UserMessage { message } => person(message)?,
        Event::AgentMessage { message } => words(None, None, message)?,
        Event::ItemCompleted { turn_id, item } => return of_an_item(turn_id, item),
        Event::Another => return None,
    })
}

fn person(text: String) -> Option<Holds> {
    (!text.trim().is_empty()).then_some(Holds::Person { text })
}

fn words(turn: Option<String>, message: Option<String>, text: String) -> Option<Holds> {
    (!text.trim().is_empty()).then_some(Holds::Words {
        turn,
        message,
        text,
    })
}

fn of_an_item(turn: String, item: Item) -> Option<Holds> {
    let (id, tool, input, state, returned) = match item {
        Item::UserMessage { content } => return person(texts(&content)),
        Item::AgentMessage { id, content } => return words(Some(turn), Some(id), texts(&content)),
        Item::CommandExecution {
            id,
            command,
            status,
            aggregated_output,
        } => {
            let input = json!({ "command": as_typed(&command) });
            let state = state_of(&status)?;
            (id, "Bash".to_owned(), input, state, aggregated_output)
        }
        Item::FileChange {
            id,
            changes,
            status,
            stdout,
            stderr,
        } => {
            let state = status.map_or(Some(StepState::Done), |status| state_of(&status))?;
            let said = if state == StepState::Done {
                stdout
            } else {
                stderr
            };
            let input = json!({ "command": as_a_patch(&changes) });
            (id, PATCH.to_owned(), input, state, said)
        }
        Item::McpToolCall {
            id,
            server,
            tool,
            arguments,
            status,
            result,
            error,
        } => {
            let named = super::step::name_of_a_call(&server, &tool);
            let error = error.as_ref().and_then(|error| error.get("message"));
            let error = error.and_then(Value::as_str).map(str::to_owned);
            let returned = error.or_else(|| result.map(super::report::as_read));
            (id, named, arguments, state_of(&status)?, returned)
        }
        Item::Another => return None,
    };
    let input = match input {
        Value::Object(input) => input,
        _ => Map::new(),
    };
    Some(Holds::Call(Box::new(Call {
        id,
        tool,
        input,
        state,
        returned: returned.filter(|returned| !returned.is_empty()),
    })))
}

/// `None` for one that is not over.
fn state_of(status: &str) -> Option<StepState> {
    match status {
        "completed" => Some(StepState::Done),
        "failed" => Some(StepState::Failed),
        "declined" => Some(StepState::Refused),
        _ => None,
    }
}

fn failed_by(info: Option<&Value>) -> FailedBy {
    // One that says more of itself is a table of one name.
    let name = info.and_then(|info| {
        let named = info.as_object().and_then(|info| info.keys().next());
        info.as_str().or_else(|| named.map(String::as_str))
    });
    match name.unwrap_or_default() {
        "usage_limit_exceeded" | "rate_limit_exceeded" => FailedBy::RateLimit,
        "unauthorized" => FailedBy::SignIn,
        "model_not_found" => FailedBy::NoSuchModel,
        "bad_request" => FailedBy::Request,
        "internal_server_error" | "server_overloaded" => FailedBy::Server,
        "context_window_exceeded" => FailedBy::TooLong,
        _ => FailedBy::Unknown,
    }
}

fn texts(content: &[Value]) -> String {
    let texts = content.iter().filter_map(|part| part.get("text")?.as_str());
    texts.collect::<Vec<_>>().join("\n")
}

/// Codex keeps the shell it gave the command to as well: `/bin/zsh -lc <command>`.
fn as_typed(command: &[String]) -> String {
    match command {
        [_, .., option, typed] if gives_a_command(option) => typed.clone(),
        words => words.join(" "),
    }
}

fn gives_a_command(option: &str) -> bool {
    (option.starts_with('-') && option.ends_with('c'))
        || option.eq_ignore_ascii_case("-Command")
        || option.eq_ignore_ascii_case("/c")
}

/// As the tool was given it, which the file does not keep.
fn as_a_patch(changes: &Map<String, Value>) -> String {
    let mut patch = String::from("*** Begin Patch\n");
    for (path, change) in changes {
        let text = |name: &str| change.get(name).and_then(Value::as_str);
        let (mark, body) = match text("type") {
            Some("add") => {
                let added = text("content").unwrap_or_default().lines();
                ("Add", added.map(|line| format!("+{line}\n")).collect())
            }
            Some("delete") => ("Delete", String::new()),
            _ => (
                "Update",
                text("unified_diff").unwrap_or_default().to_owned(),
            ),
        };
        patch.push_str(&format!("*** {mark} File: {path}\n"));
        if let Some(moved) = text("move_path") {
            patch.push_str(&format!("*** Move to: {moved}\n"));
        }
        for line in body.lines() {
            // The head of a diff names the file with the signs of a changed line.
            if !line.starts_with("--- ") && !line.starts_with("+++ ") {
                patch.push_str(line);
                patch.push('\n');
            }
        }
    }
    patch.push_str("*** End Patch");
    patch
}
