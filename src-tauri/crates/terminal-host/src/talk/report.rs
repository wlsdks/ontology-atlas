//! One report of a hook as Claude Code writes it (2.1.358; <https://code.claude.com/docs/en/hooks>).
//! What it holds beside these fields is not read.

use agent_talk::{RunsOn, SessionName};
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
    pub(super) name: SessionName,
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
        Self {
            mode: of_the_talk(beside.permission_mode),
            model: of_the_talk(beside.model),
            session: session.map(|name| NamedSession { name, holds_words }),
        }
    }
}

#[derive(Deserialize)]
pub(super) struct ToolCall {
    pub(super) tool_use_id: String,
    pub(super) tool_name: String,
    pub(super) tool_input: Map<String, Value>,
    pub(super) tool_response: Option<Value>,
    pub(super) error: Option<String>,
    pub(super) is_interrupt: Option<bool>,
    pub(super) permission_mode: Option<String>,
    pub(super) cwd: Option<String>,
    /// Of a tool that a server brought.
    pub(super) mcp_server: Option<Value>,
    #[serde(flatten)]
    pub(super) by: By,
}

impl ToolCall {
    /// Where its server was set up.
    pub(super) fn server_from(&self) -> Option<&str> {
        self.mcp_server.as_ref()?.get("source")?.as_str()
    }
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
    #[serde(default)]
    pub(super) permission_suggestions: Option<Value>,
    #[serde(flatten)]
    pub(super) by: By,
}

/// Both are there only for an agent beside the main conversation.
#[derive(Deserialize)]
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
            Self::PreToolUse(tool) | Self::PostToolUse(tool) | Self::PostToolUseFailure(tool) => {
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
