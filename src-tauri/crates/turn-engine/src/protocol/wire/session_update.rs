//! What an agent tells of a conversation while it works.

use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Number;
use serde_json::value::RawValue;

use super::ids::{MessageId, ModeId, ToolCallId};
use super::json::Json;
use super::lenient;

/// One `session/update`, by its `sessionUpdate`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "sessionUpdate", rename_all = "snake_case")]
pub enum SessionUpdate {
    UserMessageChunk(Chunk),
    AgentMessageChunk(Chunk),
    AgentThoughtChunk(Chunk),
    ToolCall(Box<ToolCall>),
    /// Only what changed of a call told before.
    ToolCallUpdate(Box<ToolCall>),
    Plan(Plan),
    UsageUpdate(ContextWindow),
    AvailableCommandsUpdate(SlashCommands),
    CurrentModeUpdate(ModeChange),
    /// A kind these types do not know, or an update that names none, whole.
    #[serde(untagged)]
    Unknown(Json),
}

impl SessionUpdate {
    pub(super) fn read(update: &RawValue) -> Self {
        fn body<T: for<'de> Deserialize<'de>>(
            update: &RawValue,
            of: fn(T) -> SessionUpdate,
        ) -> Option<SessionUpdate> {
            lenient::read_object(update).map(of)
        }
        let kind = lenient::tag(update, "sessionUpdate");
        let known = match kind.as_deref().unwrap_or_default() {
            "user_message_chunk" => body(update, Self::UserMessageChunk),
            "agent_message_chunk" => body(update, Self::AgentMessageChunk),
            "agent_thought_chunk" => body(update, Self::AgentThoughtChunk),
            "tool_call" => body(update, Self::ToolCall),
            "tool_call_update" => body(update, Self::ToolCallUpdate),
            "plan" => body(update, Self::Plan),
            "usage_update" => body(update, Self::UsageUpdate),
            "available_commands_update" => body(update, Self::AvailableCommandsUpdate),
            "current_mode_update" => body(update, Self::CurrentModeUpdate),
            _ => None,
        };
        known.unwrap_or_else(|| Self::Unknown(Json::of(update)))
    }
}

/// A piece of a message, joined to the piece before it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Chunk {
    #[serde(deserialize_with = "lenient::object")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content: Option<ContentBlock>,
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message_id: Option<MessageId>,
}

/// The words of a content block of any kind; a picture's bytes stay in the line.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct ContentBlock {
    #[serde(rename = "type", deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
}

/// A tool call as a `tool_call`, a `tool_call_update` or a permission request states it. A member it
/// leaves out is `None`, which in an update means unchanged.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ToolCall {
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_call_id: Option<ToolCallId>,
    /// Words for a person; some agents put the tool's name here and send no `name`.
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<ToolKind>,
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<ToolStatus>,
    #[serde(deserialize_with = "lenient::objects")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content: Option<Vec<ToolContent>>,
    #[serde(deserialize_with = "lenient::objects")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub locations: Option<Vec<Location>>,
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub raw_input: Option<Json>,
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub raw_output: Option<Json>,
    #[serde(rename = "_meta", deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Json>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ToolKind {
    Read,
    Edit,
    Delete,
    Move,
    Search,
    Execute,
    Think,
    Fetch,
    SwitchMode,
    Other,
    /// A kind these types do not know: nothing may be allowed on the strength of it.
    #[serde(untagged)]
    Unknown(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ToolStatus {
    Pending,
    InProgress,
    Completed,
    Failed,
    Cancelled,
    #[serde(untagged)]
    Unknown(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ToolContent {
    Content(Said),
    Diff(Diff),
    Terminal(TerminalShown),
    #[serde(untagged)]
    Unknown(Json),
}

impl<'de> Deserialize<'de> for ToolContent {
    fn deserialize<D: Deserializer<'de>>(from: D) -> Result<Self, D::Error> {
        let text = <&RawValue>::deserialize(from)?;
        let known = match lenient::tag(text, "type").as_deref() {
            Some("content") => lenient::read_object(text).map(Self::Content),
            Some("diff") => lenient::read_object(text).map(Self::Diff),
            Some("terminal") => lenient::read_object(text).map(Self::Terminal),
            _ => None,
        };
        Ok(known.unwrap_or_else(|| Self::Unknown(Json::of(text))))
    }
}

/// What a tool said, or what its server asks the person.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Said {
    #[serde(deserialize_with = "lenient::object")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content: Option<ContentBlock>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Diff {
    pub path: String,
    /// `None` for a file that was not there.
    pub old_text: Option<String>,
    pub new_text: String,
}

/// A terminal of the client, which Atlas never offers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalShown {
    pub terminal_id: String,
}

/// A file a call says it touches, as the agent wrote it: a claim, not a file found.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Location {
    pub path: String,
    #[serde(default, deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<u64>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Plan {
    /// `None` when one entry is no object: a plan with a hole counts wrong.
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub entries: Option<Vec<PlanEntry>>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct PlanEntry {
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content: Option<String>,
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub priority: Option<String>,
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
}

/// How full the conversation is and what it cost so far; what a program adds of its limits is in
/// `meta`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct ContextWindow {
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub used: Option<Number>,
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<Number>,
    #[serde(deserialize_with = "lenient::object")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cost: Option<Cost>,
    #[serde(rename = "_meta", deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Json>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Cost {
    pub amount: Number,
    pub currency: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SlashCommands {
    #[serde(deserialize_with = "lenient::objects")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub available_commands: Option<Vec<SlashCommand>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SlashCommand {
    pub name: String,
    #[serde(default, deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

/// The agent moved the conversation to another mode by itself.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ModeChange {
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_mode_id: Option<ModeId>,
}
