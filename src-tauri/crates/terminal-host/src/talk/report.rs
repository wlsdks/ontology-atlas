//! One report of a hook as Claude Code writes it (2.1.358; <https://code.claude.com/docs/en/hooks>).
//! What it holds beside these fields is not read.

use agent_talk::{KeptSession, RunsOn, SessionName};
use serde::Deserialize;
use serde_json::{Map, Value};

/// Of a tool, an agent, a turn or a message. A longer one is a form this does not know.
const LONGEST_NAME: usize = 512;
const LONGEST_FOLDER: usize = 4 * 1024;

#[derive(Deserialize)]
#[serde(tag = "hook_event_name")]
pub(super) enum Report {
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
    PreToolUse(ToolCall),
    PostToolUse(ToolCall),
    PostToolUseFailure(ToolCall),
    /// Of the mode in which Claude Code decides by itself. No other refusal is told by a hook.
    PermissionDenied(ToolCall),
    PermissionRequest(Request),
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

/// What nearly every report names beside what it tells.
#[derive(Default)]
pub(super) struct Named {
    pub(super) mode: Option<String>,
    pub(super) model: Option<String>,
    pub(super) session: Option<NamedSession>,
}

/// The conversation Claude Code reports of, by its own name for it.
pub(super) struct NamedSession {
    pub(super) kept: KeptSession,
    /// Whether this very report shows that something was said in it, so that another run can go on with it.
    pub(super) holds_words: bool,
}

impl Named {
    pub(super) fn read(written: &[u8]) -> Self {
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
            return Self::default();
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
        Self {
            mode: of_the_talk(beside.permission_mode),
            model: of_the_talk(beside.model),
            session: session.map(|kept| NamedSession { kept, holds_words }),
        }
    }
}

#[derive(Clone, Deserialize)]
pub(super) struct ToolCall {
    pub(super) tool_use_id: String,
    pub(super) tool_name: String,
    pub(super) tool_input: Map<String, Value>,
    pub(super) tool_response: Option<Value>,
    pub(super) error: Option<String>,
    /// Of one that was denied.
    pub(super) reason: Option<String>,
    pub(super) is_interrupt: Option<bool>,
    pub(super) permission_mode: Option<String>,
    pub(super) cwd: Option<String>,
    pub(super) mcp_server: Option<ServerOfTool>,
    #[serde(flatten)]
    pub(super) by: By,
}

/// Of a tool that a server brought. A form this does not know says nothing of where it is from.
#[derive(Clone, Deserialize)]
#[serde(transparent)]
pub(super) struct ServerOfTool(Value);

/// Where a server is from that was handed to the run alone.
const HANDED_TO_THE_RUN: &str = "dynamic";

impl ServerOfTool {
    /// Where it was set up.
    pub(super) fn from(&self) -> Option<&str> {
        self.0.get("source")?.as_str()
    }

    pub(super) fn is_handed_to_the_run(&self) -> bool {
        self.from() == Some(HANDED_TO_THE_RUN)
    }
}

/// Of a call whose report cannot be read: what a look at its bytes still tells.
pub(super) fn call_in(head: &[u8], tail: &[u8]) -> Option<ToolCall> {
    let named = |name: &str| first_named(head, name).or_else(|| last_named(tail, name));
    let agent_id = named("agent_id");
    Some(ToolCall {
        // It stands behind what the tool is given.
        tool_use_id: last_named(tail, "tool_use_id").or_else(|| last_named(head, "tool_use_id"))?,
        tool_name: named("tool_name")?,
        tool_input: Map::new(),
        tool_response: None,
        error: None,
        reason: None,
        is_interrupt: None,
        permission_mode: None,
        cwd: None,
        mcp_server: None,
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
pub(super) fn left_running(tasks: Option<&[Value]>) -> RunsOn {
    match tasks {
        Some([]) => RunsOn::Nothing,
        _ => RunsOn::MayBe,
    }
}

/// Of a notice that Claude Code waits for a message.
pub(super) fn is_idle(kind: Option<&str>) -> bool {
    kind == Some("idle_prompt")
}

#[derive(Deserialize)]
pub(super) struct Request {
    pub(super) tool_name: String,
    pub(super) tool_input: Map<String, Value>,
    /// The folder Claude Code works in.
    pub(super) cwd: Option<String>,
    pub(super) mcp_server: Option<ServerOfTool>,
    #[serde(default)]
    pub(super) permission_suggestions: Option<Value>,
    #[serde(flatten)]
    pub(super) by: By,
}

/// Both are there only for an agent beside the main conversation.
#[derive(Clone, Deserialize)]
pub(super) struct By {
    pub(super) agent_id: Option<String>,
    pub(super) agent_type: Option<String>,
}

impl By {
    fn names(&self) -> [Option<&str>; 2] {
        [self.agent_id.as_deref(), self.agent_type.as_deref()]
    }
}

impl Report {
    /// None for a form this does not know, as of a newer Claude Code.
    pub(super) fn read(written: &[u8]) -> Option<Self> {
        let report: Self = serde_json::from_slice(written).ok()?;
        let folder = match &report {
            Self::PermissionRequest(request) => request.cwd.as_deref(),
            Self::PreToolUse(tool) => tool.cwd.as_deref(),
            _ => None,
        };
        let names = report.names();
        let is_known = names
            .iter()
            .flatten()
            .all(|name| name.len() <= LONGEST_NAME)
            && folder.is_none_or(|folder| folder.len() <= LONGEST_FOLDER);
        is_known.then_some(report)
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
