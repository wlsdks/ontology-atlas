//! The lines an agent sends.

use std::borrow::Cow;
use std::fmt;

use atlas_contract::{Definite, PageType, WireOutput};
use serde::de::{DeserializeOwned, IgnoredAny, MapAccess, Visitor};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::value::RawValue;

use super::ids::{ModeId, ModelId, OptionId, RequestId, SessionId};
use super::json::{Json, Meta};
use super::kinds::words;
use super::lenient;
use super::session_update::{ConfigOption, SessionUpdate, ToolCall};
use crate::limits::{LINE_FRONT_BYTES, LONGEST_LINE_BYTES};

pub(super) const SESSION_UPDATE: &str = "session/update";
pub(super) const REQUEST_PERMISSION: &str = "session/request_permission";
pub(super) const CANCEL_REQUEST: &str = "$/cancel_request";

/// One line of an agent, and what it was read as.
#[derive(Clone, PartialEq)]
pub struct AgentLine {
    raw: String,
    said: Result<AgentSaid, Unread>,
}

/// Why a line is no message. The conversation goes on.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Unread {
    Blank,
    /// A banner, or a line cut in the middle.
    NotJson,
    /// JSON that asks, tells and answers nothing.
    NotAMessage,
    /// The line itself is not kept.
    TooLong {
        bytes: usize,
        /// Set when the front of the line shows a request: the agent waits for an answer to it.
        ask: Option<LongAsk>,
    },
}

/// What is known of a request too long to read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LongAsk {
    pub id: RequestId,
    pub method: String,
}

impl AgentLine {
    pub fn read(raw: String) -> Self {
        let bytes = raw.len();
        if bytes > LONGEST_LINE_BYTES {
            let front = raw.get(..raw.floor_char_boundary(LINE_FRONT_BYTES));
            return Self::too_long(front.unwrap_or_default(), bytes);
        }
        Self {
            said: AgentSaid::read(&raw),
            raw,
        }
    }

    /// A line over [`LONGEST_LINE_BYTES`], by its first [`LINE_FRONT_BYTES`]: a reader of the pipe
    /// need not hold the rest.
    pub fn too_long(front: &str, bytes: usize) -> Self {
        Self {
            raw: String::new(),
            said: Err(Unread::TooLong {
                bytes,
                ask: LongAsk::read(front),
            }),
        }
    }

    /// The line as it was sent; empty for one too long.
    pub fn raw(&self) -> &str {
        &self.raw
    }

    pub const fn said(&self) -> Result<&AgentSaid, &Unread> {
        self.said.as_ref()
    }

    pub fn into_said(self) -> Result<AgentSaid, Unread> {
        self.said
    }
}

impl LongAsk {
    pub fn is_permission(method: &str) -> bool {
        method == REQUEST_PERMISSION
    }

    fn read(front: &str) -> Option<Self> {
        let mut read = Front::default();
        // It ends in an error where the front does; what came before is in `read`.
        let _ = serde_json::Deserializer::from_str(trimmed(front)).deserialize_map(&mut read);
        Some(Self {
            id: read.id.filter(|id| id.0.text() != RawValue::NULL.get())?,
            method: read.method?,
        })
    }
}

/// The two members of a message that say what waits for an answer, filled as they come by.
#[derive(Default)]
struct Front {
    id: Option<RequestId>,
    method: Option<String>,
}

impl<'de> Visitor<'de> for &mut Front {
    type Value = ();

    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("a message")
    }

    fn visit_map<M: MapAccess<'de>>(self, mut members: M) -> Result<(), M::Error> {
        // The front may end inside a number: an id counts once the line goes on after it.
        let mut id = None;
        loop {
            let next = members.next_key::<String>()?;
            if id.is_some() {
                self.id = id.take();
            }
            let Some(name) = next else { return Ok(()) };
            match name.as_str() {
                "id" => id = Some(RequestId(members.next_value()?)),
                "method" => self.method = Some(members.next_value()?),
                _ => drop(members.next_value::<IgnoredAny>()?),
            }
        }
    }
}

/// The page trims a byte-order mark too.
fn trimmed(line: &str) -> &str {
    line.trim_matches(|letter: char| letter.is_whitespace() || letter == '\u{feff}')
}

/// The line's size in place of the line, which may be 16 MiB and says again what `said` does.
impl fmt::Debug for AgentLine {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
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
    /// The program could not read a line of Atlas, and so names none: whatever that line said, a
    /// cancel too, did not reach it.
    CouldNotRead(RpcError),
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
    /// The agent takes back a request of its own that waits for an answer. No answer is due any more.
    /// It may come after the answer to the prompt the request belonged to.
    Withdraws(Withdrawal),
    Unknown(Unknown),
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
#[serde(rename_all = "camelCase")]
pub struct Withdrawal {
    pub request_id: RequestId,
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
            Self::Result(json) => Ok(json.read_object().unwrap_or_default()),
            Self::Error(error) => Err(error),
        }
    }
}

impl AgentSaid {
    fn read(raw: &str) -> Result<Self, Unread> {
        let sent = trimmed(raw);
        if sent.is_empty() {
            return Err(Unread::Blank);
        }
        let line = whole_characters::in_json_text(sent);
        let Ok(members) = lenient::members(&line) else {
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
        // The agent knows its id only as it sent it, half a character included.
        let as_sent = matches!(line, Cow::Owned(_)).then(|| lenient::members(sent).ok());
        let as_sent = as_sent.flatten().and_then(|sent| sent.get("id").copied());
        let id = member("id").map(|id| RequestId(Json::of(as_sent.unwrap_or(id))));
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
                answer: member("error")
                    .filter(|error| says_something(error))
                    .map_or_else(
                        || Answer::Result(Json::of(member("result").unwrap_or(RawValue::NULL))),
                        |error| Answer::Error(RpcError(Json::of(error))),
                    ),
            }),
            (None, None) => member("error")
                .filter(|error| says_something(error))
                .map(|error| Self::CouldNotRead(RpcError(Json::of(error))))
                .ok_or(Unread::NotAMessage),
        }
    }
}

/// Some programs send `"error": false` with a result.
fn says_something(error: &RawValue) -> bool {
    let is_zero = serde_json::from_str::<f64>(error.get()).is_ok_and(|number| number == 0.0);
    !is_zero && !matches!(error.get(), "false" | "\"\"")
}

impl AgentAsk {
    fn read(method: String, params: &RawValue) -> Self {
        if method == REQUEST_PERMISSION {
            // Asked in a shape nobody knows, it offers no option, and is still answered.
            let read: Option<PermissionRequest> = lenient::read_object(params);
            return Self::Permission(Box::new(PermissionRequest {
                whole: Some(Json::of(params)),
                ..read.unwrap_or_default()
            }));
        }
        Self::Unknown(Unknown {
            method,
            params: Json::of(params),
        })
    }
}

#[derive(Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
#[serde(rename_all = "camelCase")]
pub(super) struct UpdateParams<U> {
    #[serde(default, deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) session_id: Option<SessionId>,
    pub(super) update: U,
}

impl AgentNews {
    fn read(method: String, params: &RawValue) -> Self {
        if method == SESSION_UPDATE
            && let Some(UpdateParams { session_id, update }) =
                lenient::read_object::<UpdateParams<&RawValue>>(params)
        {
            return Self::Update {
                session_id,
                update: SessionUpdate::read(update),
            };
        }
        if method == CANCEL_REQUEST
            && let Some(withdrawal) = lenient::read_object(params)
        {
            return Self::Withdraws(withdrawal);
        }
        Self::Unknown(Unknown {
            method,
            params: Json::of(params),
        })
    }
}

/// An error an agent answered, whole: programs put their own words and codes in it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, PageType)]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs", type = "unknown")]
pub struct RpcError(Json);

impl WireOutput for RpcError {}
impl Definite for RpcError {}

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
        self.0.read_object().map(|Code { code }| code)
    }
}

/// `session/request_permission`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
#[serde(rename_all = "camelCase", default)]
pub struct PermissionRequest {
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_id: Option<SessionId>,
    #[serde(deserialize_with = "lenient::objects")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub options: Option<Vec<PermissionOption>>,
    #[serde(skip_serializing_if = "AskedCall::is_unstated")]
    pub tool_call: AskedCall,
    #[serde(rename = "_meta", deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
    /// All of it as it was sent, for a person to be shown.
    #[serde(skip)]
    pub whole: Option<Json>,
}

impl PermissionRequest {
    pub fn call(&self) -> Option<&ToolCall> {
        match &self.tool_call {
            AskedCall::Stated(call) => Some(call),
            AskedCall::Unstated | AskedCall::Unreadable(_) => None,
        }
    }

    /// Words for a person: the call's title, or what its first text asks.
    pub fn title(&self) -> Option<String> {
        let call = self.call()?;
        let title = call.title.clone().filter(|title| !title.trim().is_empty());
        title.or_else(|| {
            let mut contents = call.content.iter().flatten();
            contents.find_map(|content| {
                let text = content.block()?.text?;
                let words = text.trim();
                (!words.is_empty()).then(|| words.to_string())
            })
        })
    }

    /// The option that refuses once; `None` when the request offers no way to.
    pub fn refusal(&self) -> Option<&OptionId> {
        let mut options = self.options.iter().flatten();
        let refusal = options.find(|option| option.kind == OptionKind::RejectOnce)?;
        Some(&refusal.option_id)
    }
}

/// What a permission request asks about.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize), serde(untagged))]
pub enum AskedCall {
    #[default]
    Unstated,
    /// It is stated in a shape nobody knows, so what would be allowed is unknown: only a person may
    /// allow it.
    Unreadable(Json),
    Stated(Box<ToolCall>),
}

impl AskedCall {
    #[cfg(any(test, feature = "test-hooks"))]
    const fn is_unstated(&self) -> bool {
        matches!(self, Self::Unstated)
    }
}

impl<'de> Deserialize<'de> for AskedCall {
    fn deserialize<D: Deserializer<'de>>(from: D) -> Result<Self, D::Error> {
        let text = <&RawValue>::deserialize(from)?;
        if text.get() == RawValue::NULL.get() {
            return Ok(Self::Unstated);
        }
        let call = lenient::read_object(text).map(Self::Stated);
        Ok(call.unwrap_or_else(|| Self::Unreadable(Json::of(text))))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
#[serde(rename_all = "camelCase")]
pub struct PermissionOption {
    #[serde(deserialize_with = "lenient::word")]
    pub option_id: OptionId,
    #[serde(deserialize_with = "lenient::word")]
    pub kind: OptionKind,
    #[serde(default, deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// What an `allow_always` would change, in the program's own shape.
    #[serde(rename = "_meta", default, deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

words! {
    pub enum OptionKind {
        "allow_once" => AllowOnce,
        "allow_always" => AllowAlways,
        "reject_once" => RejectOnce,
        "reject_always" => RejectAlways,
    }

    pub enum StopReason {
        "end_turn" => EndTurn,
        "max_tokens" => MaxTokens,
        "max_turn_requests" => MaxTurnRequests,
        "refusal" => Refusal,
        "cancelled" => Cancelled,
    }
}

/// The answer to `initialize`, as far as Atlas acts on it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
#[serde(rename_all = "camelCase", default)]
pub struct Initialized {
    #[serde(deserialize_with = "lenient::object")]
    #[serde(skip_serializing_if = "Option::is_none")]
    agent_capabilities: Option<AgentCapabilities>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
#[serde(rename_all = "camelCase", default)]
struct AgentCapabilities {
    #[serde(deserialize_with = "lenient::object")]
    #[serde(skip_serializing_if = "Option::is_none")]
    session_capabilities: Option<SessionCapabilities>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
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
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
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
    /// Some programs name their models only here, and take `session/set_config_option` for a choice.
    #[serde(deserialize_with = "lenient::objects")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub config_options: Option<Vec<ConfigOption>>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
#[serde(rename_all = "camelCase", default)]
pub struct Models {
    #[serde(deserialize_with = "lenient::objects")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub available_models: Option<Vec<ModelChoice>>,
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_model_id: Option<ModelId>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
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

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
#[serde(rename_all = "camelCase", default)]
pub struct Modes {
    #[serde(deserialize_with = "lenient::objects")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub available_modes: Option<Vec<ModeChoice>>,
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_mode_id: Option<ModeId>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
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
    pub meta: Option<Meta>,
}

/// The answer to `session/list`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
#[serde(default)]
pub struct SessionRows {
    #[serde(deserialize_with = "lenient::objects")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sessions: Option<Vec<SessionRow>>,
}

/// A conversation of any folder: agents ignore the folder the list was asked for.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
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
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
#[serde(rename_all = "camelCase", default)]
pub struct TurnEnded {
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stop_reason: Option<StopReason>,
}
