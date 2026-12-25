//! The lines Atlas sends.

use std::fmt;

#[cfg(any(test, feature = "test-hooks"))]
use serde::Deserialize;
use serde::Serialize;
use serde_json::{Map, Value};

use super::ids::{CallId, ConfigId, ConfigValue, ModeId, ModelId, OptionId, RequestId, SessionId};
use super::json::Envelope;
use super::kinds::calls;

pub(super) const SESSION_CANCEL: &str = "session/cancel";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AtlasSaid {
    Calls {
        id: CallId,
        call: AtlasCall,
    },
    /// Has no answer of its own: the open `session/prompt` answers that it was cancelled.
    Cancels(SessionCancel),
    Answers {
        id: RequestId,
        answer: AtlasAnswer,
    },
}

calls! {
    pub enum AtlasCall {
        "initialize" => Initialize(Initialize),
        "session/new" => New(SessionNew),
        "session/load" => Load(SessionLoad),
        "session/list" => List(SessionList),
        "session/prompt" => Prompt(Prompt),
        "session/set_model" => SetModel(SetModel),
        "session/set_mode" => SetMode(SetMode),
        "session/set_config_option" => SetConfigOption(SetConfigOption),
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AtlasAnswer {
    Permission(PermissionOutcome),
    NotOffered(NotOffered),
}

impl AtlasSaid {
    pub fn line(&self) -> Result<String, serde_json::Error> {
        match self {
            Self::Calls { id, call } => call.line(*id),
            Self::Cancels(params) => Envelope::notification(SESSION_CANCEL, params).line(),
            Self::Answers { id, answer } => match answer {
                AtlasAnswer::Permission(outcome) => {
                    Envelope::result(id, &Outcome { outcome }).line()
                }
                AtlasAnswer::NotOffered(error) => Envelope::error(id, error).line(),
            },
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Deserialize))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Initialize {
    pub protocol_version: u16,
    pub client_capabilities: ClientCapabilities,
    pub client_info: ClientInfo,
}

/// What Atlas offers an agent: nothing. It serves no files and no terminal, and an agent that asks
/// for one anyway is told [`NotOffered`].
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Deserialize))]
#[serde(deny_unknown_fields)]
pub struct ClientCapabilities {}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Deserialize))]
#[serde(deny_unknown_fields)]
pub struct ClientInfo {
    pub name: String,
    pub title: String,
    pub version: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Deserialize))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SessionNew {
    pub cwd: String,
    pub mcp_servers: Vec<McpServer>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub system_prompt: Option<SystemPrompt>,
    /// What only one program reads.
    #[serde(rename = "_meta", default, skip_serializing_if = "Option::is_none")]
    pub meta: Option<Map<String, Value>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Deserialize))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SessionLoad {
    pub session_id: SessionId,
    pub cwd: String,
    pub mcp_servers: Vec<McpServer>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub system_prompt: Option<SystemPrompt>,
    /// As on [`SessionNew`]: the agent reads it again for the conversation it reopens.
    #[serde(rename = "_meta", default, skip_serializing_if = "Option::is_none")]
    pub meta: Option<Map<String, Value>>,
}

/// Only ever added to: an agent's own instructions are what make it that tool.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Deserialize))]
#[serde(tag = "mode", rename_all = "snake_case", deny_unknown_fields)]
pub enum SystemPrompt {
    Append { content: Vec<PromptBlock> },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Deserialize))]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum PromptBlock {
    Text { text: String },
}

/// A tool server the agent starts or calls.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Deserialize))]
#[serde(untagged)]
pub enum McpServer {
    Http(HttpServer),
    Stdio(StdioServer),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Deserialize))]
#[serde(deny_unknown_fields)]
pub struct HttpServer {
    #[serde(rename = "type")]
    pub transport: HttpTransport,
    pub name: String,
    pub url: String,
    pub headers: Vec<ServerValue>,
}

/// Agents know a server they call by this word; one they start has none.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Deserialize))]
#[serde(rename_all = "snake_case")]
pub enum HttpTransport {
    Http,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Deserialize))]
#[serde(deny_unknown_fields)]
pub struct StdioServer {
    pub name: String,
    pub command: String,
    pub args: Vec<String>,
    pub env: Vec<ServerValue>,
}

/// An environment variable or a header of a tool server.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Deserialize))]
#[serde(untagged, deny_unknown_fields)]
pub enum ServerValue {
    Stated {
        name: String,
        value: SettingValue,
    },
    /// The place of a secret, for which Atlas puts the value in last. No agent receives this form.
    Held {
        name: String,
        #[serde(rename = "__atlasSecretRef")]
        secret_ref: String,
    },
}

/// A value that may be a token, so it is never printed.
#[derive(Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Deserialize))]
#[serde(transparent)]
pub struct SettingValue(pub String);

impl fmt::Debug for SettingValue {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("SettingValue(hidden)")
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Deserialize))]
#[serde(deny_unknown_fields)]
pub struct SessionList {
    pub cwd: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Deserialize))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Prompt {
    pub session_id: SessionId,
    pub prompt: Vec<PromptBlock>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Deserialize))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SetModel {
    pub session_id: SessionId,
    pub model_id: ModelId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Deserialize))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SetMode {
    pub session_id: SessionId,
    pub mode_id: ModeId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Deserialize))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SetConfigOption {
    pub session_id: SessionId,
    pub config_id: ConfigId,
    pub value: ConfigValue,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Deserialize))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SessionCancel {
    pub session_id: SessionId,
}

/// The answer to a permission request.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Deserialize))]
#[serde(tag = "outcome", rename_all = "snake_case", deny_unknown_fields)]
pub enum PermissionOutcome {
    #[serde(rename_all = "camelCase")]
    Selected { option_id: OptionId },
    /// The turn was stopped, or the request offers no way to refuse.
    Cancelled,
}

#[derive(Serialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Deserialize))]
#[serde(deny_unknown_fields)]
pub(super) struct Outcome<O> {
    pub(super) outcome: O,
}

/// The answer to a request for something Atlas does not do.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Deserialize))]
#[serde(deny_unknown_fields)]
pub struct NotOffered {
    code: i64,
    message: String,
}

impl NotOffered {
    pub fn method(method: &str) -> Self {
        Self {
            code: super::RpcError::METHOD_NOT_FOUND,
            message: format!("capability not declared: {method}"),
        }
    }
}
