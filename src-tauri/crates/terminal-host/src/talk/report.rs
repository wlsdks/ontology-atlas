//! One report of a hook as Claude Code writes it (2.1.358; <https://code.claude.com/docs/en/hooks>).
//! What it holds beside these fields is not read.

use serde::Deserialize;
use serde_json::{Map, Value};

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

#[derive(Deserialize)]
pub(super) struct ToolCall {
    pub(super) tool_use_id: String,
    pub(super) tool_name: String,
    pub(super) tool_input: Map<String, Value>,
    pub(super) tool_response: Option<Value>,
    pub(super) error: Option<String>,
    pub(super) is_interrupt: Option<bool>,
    #[serde(flatten)]
    pub(super) by: By,
}

#[derive(Deserialize)]
pub(super) struct Request {
    pub(super) tool_name: String,
    pub(super) tool_input: Map<String, Value>,
    /// The folder Claude Code works in.
    pub(super) cwd: Option<String>,
    #[serde(flatten)]
    pub(super) by: By,
}

/// Both are there only for an agent beside the main conversation.
#[derive(Deserialize)]
pub(super) struct By {
    pub(super) agent_id: Option<String>,
    pub(super) agent_type: Option<String>,
}

impl Report {
    /// None for a form this does not know, as of a newer Claude Code.
    pub(super) fn read(written: &[u8]) -> Option<Self> {
        serde_json::from_slice(written).ok()
    }
}
