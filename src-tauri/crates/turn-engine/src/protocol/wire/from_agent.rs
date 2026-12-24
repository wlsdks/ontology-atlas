//! The lines an agent sends.

use std::collections::HashMap;

use serde::de::{DeserializeOwned, IgnoredAny};
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;

use super::ids::{ModeId, ModelId, OptionId, RequestId, SessionId};
use super::json::{Envelope, Json};
use super::session_update::{SessionUpdate, ToolCall};
use super::{lenient, method};
use crate::limits::LONGEST_LINE_BYTES;

/// One line of an agent, and what it was read as.
#[derive(Clone, PartialEq)]
pub struct AgentLine {
    raw: String,
    said: Result<AgentSaid, Unread>,
}

/// Why a line is no message. The conversation goes on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Unread {
    Blank,
    /// A banner, or a line cut in the middle.
    NotJson,
    /// JSON that asks, tells and answers nothing.
    NotAMessage,
    /// The line itself is not kept.
    TooLong {
        bytes: usize,
    },
}

impl AgentLine {
    pub fn read(raw: String) -> Self {
        let bytes = raw.len();
        if bytes > LONGEST_LINE_BYTES {
            return Self {
                raw: String::new(),
                said: Err(Unread::TooLong { bytes }),
            };
        }
        Self {
            said: AgentSaid::read(&raw),
            raw,
        }
    }

    /// The line as it was sent.
    pub fn raw(&self) -> &str {
        &self.raw
    }

    pub const fn said(&self) -> Result<&AgentSaid, Unread> {
        match &self.said {
            Ok(said) => Ok(said),
            Err(unread) => Err(*unread),
        }
    }
}

/// The line's size in place of the line, which may be 16 MiB and says again what `said` does.
impl std::fmt::Debug for AgentLine {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AgentLine")
            .field("bytes", &self.raw.len())
            .field("said", &self.said)
            .finish()
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum AgentSaid {
    /// Waits for an answer with this id, whatever it asks.
    Asks {
        id: RequestId,
        ask: AgentAsk,
    },
    Tells(AgentNews),
    /// Answers a call of Atlas.
    Answers {
        id: RequestId,
        answer: Answer,
    },
}

#[derive(Debug, Clone, PartialEq)]
pub enum AgentAsk {
    Permission(Box<PermissionRequest>),
    /// Something Atlas never said it can do.
    Unknown(Unknown),
}

#[derive(Debug, Clone, PartialEq)]
pub enum AgentNews {
    Update {
        session_id: Option<SessionId>,
        update: SessionUpdate,
    },
    Unknown(Unknown),
}

/// A message of a method these types do not know.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Unknown {
    pub method: String,
    pub params: Json,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Answer {
    Result(Json),
    Error(RpcError),
}

impl Answer {
    /// The result as the call it answers is answered. Anything but an object reads as one that states
    /// nothing, since agents answer `null` to a call that has no result.
    pub fn result<T: DeserializeOwned + Default>(&self) -> Result<T, &RpcError> {
        match self {
            Self::Result(json) if json.is_object() => Ok(json.parse().unwrap_or_default()),
            Self::Result(_) => Ok(T::default()),
            Self::Error(error) => Err(error),
        }
    }
}

impl AgentSaid {
    fn read(raw: &str) -> Result<Self, Unread> {
        let line = raw.trim();
        if line.is_empty() {
            return Err(Unread::Blank);
        }
        let line = lenient::whole_characters(line);
        // A map takes the last of two members with one name, as the page does; a struct refuses both.
        let Ok(members) = serde_json::from_str::<HashMap<String, &RawValue>>(&line) else {
            let is_json = serde_json::from_str::<IgnoredAny>(&line).is_ok();
            return Err(if is_json {
                Unread::NotAMessage
            } else {
                Unread::NotJson
            });
        };
        let member = |name: &str| {
            let text = members.get(name).copied();
            text.filter(|text| text.get() != RawValue::NULL.get())
        };
        let id = member("id").map(|id| RequestId(Json::of(id)));
        let method = member("method").and_then(|name| serde_json::from_str(name.get()).ok());
        let params = member("params").unwrap_or(RawValue::NULL);
        match (method, id) {
            (Some(method), Some(id)) => Ok(Self::Asks {
                id,
                ask: AgentAsk::read(method, params),
            }),
            (Some(method), None) => Ok(Self::Tells(AgentNews::read(method, params))),
            (None, Some(id)) => Ok(Self::Answers {
                id,
                answer: member("error").map_or_else(
                    || Answer::Result(Json::of(member("result").unwrap_or(RawValue::NULL))),
                    |error| Answer::Error(RpcError(Json::of(error))),
                ),
            }),
            (None, None) => Err(Unread::NotAMessage),
        }
    }

    /// The line that says this: what a scripted agent sends.
    pub fn line(&self) -> Result<String, serde_json::Error> {
        match self {
            Self::Asks { id, ask } => match ask {
                AgentAsk::Permission(request) => {
                    Envelope::request(id, method::REQUEST_PERMISSION, request).line()
                }
                AgentAsk::Unknown(Unknown { method, params }) => {
                    Envelope::request(id, method, params).line()
                }
            },
            Self::Tells(AgentNews::Update { session_id, update }) => {
                let params = UpdateParams {
                    session_id: session_id.clone(),
                    update,
                };
                Envelope::notification(method::SESSION_UPDATE, &params).line()
            }
            Self::Tells(AgentNews::Unknown(Unknown { method, params })) => {
                Envelope::notification(method, params).line()
            }
            Self::Answers { id, answer } => match answer {
                Answer::Result(result) => Envelope::result(id, result).line(),
                Answer::Error(error) => Envelope::error(id, error).line(),
            },
        }
    }
}

impl AgentAsk {
    fn read(method: String, params: &RawValue) -> Self {
        if method == method::REQUEST_PERMISSION {
            // Asked in a shape nobody knows, it offers no option, and is still answered.
            return Self::Permission(lenient::read_object(params).unwrap_or_default());
        }
        Self::Unknown(Unknown {
            method,
            params: Json::of(params),
        })
    }
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateParams<U> {
    #[serde(default, deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    session_id: Option<SessionId>,
    update: U,
}

impl AgentNews {
    fn read(method: String, params: &RawValue) -> Self {
        if method == method::SESSION_UPDATE
            && let Some(UpdateParams { session_id, update }) =
                lenient::read_object::<UpdateParams<&RawValue>>(params)
        {
            return Self::Update {
                session_id,
                update: SessionUpdate::read(update),
            };
        }
        Self::Unknown(Unknown {
            method,
            params: Json::of(params),
        })
    }
}

/// An error an agent answered, whole: programs put their own words and codes in it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(transparent)]
pub struct RpcError(Json);

impl RpcError {
    pub const METHOD_NOT_FOUND: i64 = -32601;

    pub const fn json(&self) -> &Json {
        &self.0
    }

    pub fn code(&self) -> Option<i64> {
        #[derive(Deserialize)]
        struct Code {
            code: i64,
        }
        let stated: Code = self.0.is_object().then(|| self.0.parse().ok()).flatten()?;
        Some(stated.code)
    }
}

/// `session/request_permission`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PermissionRequest {
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_id: Option<SessionId>,
    #[serde(deserialize_with = "lenient::objects")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub options: Option<Vec<PermissionOption>>,
    #[serde(deserialize_with = "lenient::object")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_call: Option<ToolCall>,
    #[serde(rename = "_meta", deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Json>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PermissionOption {
    pub option_id: OptionId,
    pub kind: OptionKind,
    #[serde(default, deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// What an `allow_always` would change, in the program's own shape.
    #[serde(rename = "_meta", default, deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Json>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OptionKind {
    AllowOnce,
    AllowAlways,
    RejectOnce,
    RejectAlways,
    #[serde(untagged)]
    Unknown(String),
}

/// The answer to `initialize`, as far as Atlas acts on it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Initialized {
    #[serde(deserialize_with = "lenient::object")]
    #[serde(skip_serializing_if = "Option::is_none")]
    agent_capabilities: Option<AgentCapabilities>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct AgentCapabilities {
    #[serde(deserialize_with = "lenient::object")]
    #[serde(skip_serializing_if = "Option::is_none")]
    session_capabilities: Option<SessionCapabilities>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct SessionCapabilities {
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    system_prompt: Option<Json>,
}

impl Initialized {
    /// Whether the agent reads `systemPrompt`; one that does not reads it under `_meta`.
    pub fn takes_system_prompt(&self) -> bool {
        let capabilities = self.agent_capabilities.as_ref();
        let sessions = capabilities.and_then(|agent| agent.session_capabilities.as_ref());
        let stated = sessions.and_then(|session| session.system_prompt.as_ref());
        stated.is_some_and(|prompt| !matches!(prompt.text(), "null" | "false"))
    }
}

/// The answer to `session/new` and `session/load`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Opened {
    /// `None` from agents that load a conversation and do not name it again.
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_id: Option<SessionId>,
    #[serde(deserialize_with = "lenient::object")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub models: Option<Models>,
    #[serde(deserialize_with = "lenient::object")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub modes: Option<Modes>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Models {
    #[serde(deserialize_with = "lenient::objects")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub available_models: Option<Vec<ModelChoice>>,
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_model_id: Option<ModelId>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ModelChoice {
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    model_id: Option<ModelId>,
    #[serde(rename = "id", deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    plain_id: Option<ModelId>,
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

impl ModelChoice {
    /// `modelId`, or the `id` some agents send for it. A model with neither cannot be chosen.
    pub fn id(&self) -> Option<&ModelId> {
        self.model_id.as_ref().or(self.plain_id.as_ref())
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Modes {
    #[serde(deserialize_with = "lenient::objects")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub available_modes: Option<Vec<ModeChoice>>,
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_mode_id: Option<ModeId>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct ModeChoice {
    /// `None` for a mode that cannot be chosen, which the page counts.
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<ModeId>,
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// Says of some programs' modes whether they still ask.
    #[serde(rename = "_meta", deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Json>,
}

/// The answer to `session/list`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct SessionRows {
    #[serde(deserialize_with = "lenient::objects")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sessions: Option<Vec<SessionRow>>,
}

/// A conversation of any folder: agents ignore the folder the list was asked for.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionRow {
    pub session_id: SessionId,
    pub cwd: String,
    #[serde(default, deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

/// The answer to `session/prompt`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TurnEnded {
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stop_reason: Option<StopReason>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StopReason {
    EndTurn,
    MaxTokens,
    MaxTurnRequests,
    Refusal,
    Cancelled,
    #[serde(untagged)]
    Unknown(String),
}
