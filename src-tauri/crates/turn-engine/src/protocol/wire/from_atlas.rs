//! The lines Atlas sends.

use std::collections::HashMap;
use std::fmt;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;

use super::ids::{CallId, ModeId, ModelId, OptionId, RequestId, SessionId};
use super::json::{Envelope, Json};
use super::method;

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

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AtlasCall {
    Initialize(Initialize),
    New(SessionNew),
    Load(SessionLoad),
    List(SessionList),
    Prompt(Prompt),
    SetModel(SetModel),
    SetMode(SetMode),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AtlasAnswer {
    Permission(PermissionOutcome),
    NotOffered(NotOffered),
}

/// Why a line is none Atlas sends.
#[derive(Debug)]
pub enum UnreadLine {
    /// Not JSON, or a member that is missing, of another shape, or not known.
    Json(serde_json::Error),
    /// Neither a call, a cancel nor an answer Atlas makes.
    NotAtlas,
}

impl From<serde_json::Error> for UnreadLine {
    fn from(error: serde_json::Error) -> Self {
        Self::Json(error)
    }
}

impl fmt::Display for UnreadLine {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Json(error) => write!(f, "not a line Atlas writes: {error}"),
            Self::NotAtlas => f.write_str("not a call, a cancel or an answer Atlas makes"),
        }
    }
}

impl std::error::Error for UnreadLine {}

impl AtlasSaid {
    pub fn line(&self) -> Result<String, serde_json::Error> {
        match self {
            Self::Calls { id, call } => match call {
                AtlasCall::Initialize(params) => {
                    Envelope::request(id, method::INITIALIZE, params).line()
                }
                AtlasCall::New(params) => Envelope::request(id, method::SESSION_NEW, params).line(),
                AtlasCall::Load(params) => {
                    Envelope::request(id, method::SESSION_LOAD, params).line()
                }
                AtlasCall::List(params) => {
                    Envelope::request(id, method::SESSION_LIST, params).line()
                }
                AtlasCall::Prompt(params) => {
                    Envelope::request(id, method::SESSION_PROMPT, params).line()
                }
                AtlasCall::SetModel(params) => {
                    Envelope::request(id, method::SESSION_SET_MODEL, params).line()
                }
                AtlasCall::SetMode(params) => {
                    Envelope::request(id, method::SESSION_SET_MODE, params).line()
                }
            },
            Self::Cancels(params) => Envelope::notification(method::SESSION_CANCEL, params).line(),
            Self::Answers { id, answer } => match answer {
                AtlasAnswer::Permission(outcome) => {
                    Envelope::result(id, &Outcome { outcome }).line()
                }
                AtlasAnswer::NotOffered(error) => Envelope::error(id, error).line(),
            },
        }
    }

    /// Reads a line of Atlas as a scripted agent hears it.
    pub fn read(line: &str) -> Result<Self, UnreadLine> {
        let members: HashMap<&str, &RawValue> = serde_json::from_str(line)?;
        let member = |name: &str| members.get(name).copied();
        let method: Option<&str> = member("method").map(read).transpose()?;
        let params = member("params").unwrap_or(RawValue::NULL);
        match (member("id"), method) {
            (Some(id), Some(method)) => Ok(Self::Calls {
                id: read(id)?,
                call: AtlasCall::read(method, params)?,
            }),
            (None, Some(method::SESSION_CANCEL)) => Ok(Self::Cancels(read(params)?)),
            (Some(id), None) => Ok(Self::Answers {
                id: RequestId(Json::of(id)),
                answer: match (member("result"), member("error")) {
                    (Some(result), None) => {
                        AtlasAnswer::Permission(read::<Outcome<_>>(result)?.outcome)
                    }
                    (None, Some(error)) => AtlasAnswer::NotOffered(read(error)?),
                    _ => return Err(UnreadLine::NotAtlas),
                },
            }),
            _ => Err(UnreadLine::NotAtlas),
        }
    }
}

fn read<'de, T: Deserialize<'de>>(text: &'de RawValue) -> Result<T, serde_json::Error> {
    serde_json::from_str(text.get())
}

impl AtlasCall {
    fn read(method: &str, params: &RawValue) -> Result<Self, UnreadLine> {
        fn call<T: DeserializeOwned>(
            params: &RawValue,
            of: fn(T) -> AtlasCall,
        ) -> Result<AtlasCall, UnreadLine> {
            Ok(of(read(params)?))
        }
        match method {
            method::INITIALIZE => call(params, Self::Initialize),
            method::SESSION_NEW => call(params, Self::New),
            method::SESSION_LOAD => call(params, Self::Load),
            method::SESSION_LIST => call(params, Self::List),
            method::SESSION_PROMPT => call(params, Self::Prompt),
            method::SESSION_SET_MODEL => call(params, Self::SetModel),
            method::SESSION_SET_MODE => call(params, Self::SetMode),
            _ => Err(UnreadLine::NotAtlas),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Initialize {
    pub protocol_version: u16,
    pub client_capabilities: ClientCapabilities,
    pub client_info: ClientInfo,
}

/// What Atlas offers an agent: nothing. It serves no files and no terminal, and an agent that asks
/// for one anyway is told [`NotOffered`].
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ClientCapabilities {}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ClientInfo {
    pub name: String,
    pub title: String,
    pub version: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SessionNew {
    pub cwd: String,
    pub mcp_servers: Vec<McpServer>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub system_prompt: Option<SystemPrompt>,
    /// What only one program reads.
    #[serde(rename = "_meta", default, skip_serializing_if = "Option::is_none")]
    pub meta: Option<Json>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SessionLoad {
    pub session_id: SessionId,
    pub cwd: String,
    pub mcp_servers: Vec<McpServer>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub system_prompt: Option<SystemPrompt>,
    /// As on [`SessionNew`]: the agent reads it again for the conversation it reopens.
    #[serde(rename = "_meta", default, skip_serializing_if = "Option::is_none")]
    pub meta: Option<Json>,
}

/// Only ever added to: an agent's own instructions are what make it that tool.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "mode", rename_all = "snake_case", deny_unknown_fields)]
pub enum SystemPrompt {
    Append { content: Vec<PromptBlock> },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum PromptBlock {
    Text { text: String },
}

/// A tool server the agent starts or calls.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum McpServer {
    Http(HttpServer),
    Stdio(StdioServer),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HttpServer {
    #[serde(rename = "type")]
    pub transport: HttpTransport,
    pub name: String,
    pub url: String,
    pub headers: Vec<ServerValue>,
}

/// Agents know a server they call by this word; one they start has none.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HttpTransport {
    Http,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StdioServer {
    pub name: String,
    pub command: String,
    pub args: Vec<String>,
    pub env: Vec<ServerValue>,
}

/// An environment variable or a header of a tool server.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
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
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct SettingValue(pub String);

impl fmt::Debug for SettingValue {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("SettingValue(hidden)")
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SessionList {
    pub cwd: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Prompt {
    pub session_id: SessionId,
    pub prompt: Vec<PromptBlock>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SetModel {
    pub session_id: SessionId,
    pub model_id: ModelId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SetMode {
    pub session_id: SessionId,
    pub mode_id: ModeId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SessionCancel {
    pub session_id: SessionId,
}

/// The answer to a permission request.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "outcome", rename_all = "snake_case", deny_unknown_fields)]
pub enum PermissionOutcome {
    #[serde(rename_all = "camelCase")]
    Selected { option_id: OptionId },
    /// The turn was stopped, or the request offers no way to refuse.
    Cancelled,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Outcome<O> {
    outcome: O,
}

/// The answer to a request for something Atlas does not do.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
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
