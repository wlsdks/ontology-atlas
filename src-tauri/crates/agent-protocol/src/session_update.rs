//! What an agent tells of a conversation while it works.

#[cfg(any(test, feature = "test-hooks"))]
use serde::Serialize;
use serde::{Deserialize, Deserializer};
use serde_json::Number;
use serde_json::value::RawValue;

use super::ids::{ConfigId, ConfigValue, MessageId, ModeId, ToolCallId};
use super::json::{Json, Meta};
use super::kinds::{tagged, words};
use super::lenient;

tagged! {
    /// One `session/update`.
    pub enum SessionUpdate by "sessionUpdate" {
        "user_message_chunk" => UserMessageChunk(Chunk),
        "agent_message_chunk" => AgentMessageChunk(Chunk),
        "agent_thought_chunk" => AgentThoughtChunk(Chunk),
        "tool_call" => ToolCall(Box<ToolCall>),
        /// Only what changed of a call told before.
        "tool_call_update" => ToolCallUpdate(Box<ToolCall>),
        "plan" => Plan(Plan),
        "usage_update" => UsageUpdate(ContextWindow),
        "available_commands_update" => AvailableCommandsUpdate(SlashCommands),
        "current_mode_update" => CurrentModeUpdate(ModeChange),
        /// Every option again. Some programs tell a move to another mode only here.
        "config_option_update" => ConfigOptionUpdate(ConfigOptions),
        "session_info_update" => SessionInfoUpdate(SessionInfo),
    }
}

/// A piece of a message, joined to the piece before it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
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
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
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
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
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
    #[serde(deserialize_with = "lenient::value")]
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
    pub meta: Option<Meta>,
}

words! {
    pub enum ToolKind {
        "read" => Read,
        "edit" => Edit,
        "delete" => Delete,
        "move" => Move,
        "search" => Search,
        "execute" => Execute,
        "think" => Think,
        "fetch" => Fetch,
        "switch_mode" => SwitchMode,
        "other" => Other,
    }

    pub enum ToolStatus {
        "pending" => Pending,
        "in_progress" => InProgress,
        "completed" => Completed,
        "failed" => Failed,
        "cancelled" => Cancelled,
    }
}

tagged! {
    pub enum ToolContent by "type" {
        "content" => Content(Said),
        "diff" => Diff(Diff),
        "terminal" => Terminal(TerminalShown),
    }
}

impl<'de> Deserialize<'de> for ToolContent {
    fn deserialize<D: Deserializer<'de>>(from: D) -> Result<Self, D::Error> {
        Ok(Self::read(<&RawValue>::deserialize(from)?))
    }
}

impl ToolContent {
    /// The block it holds. An entry that does not say its kind may still ask a question.
    pub fn block(&self) -> Option<ContentBlock> {
        match self {
            Self::Content(said) => said.content.clone(),
            Self::Unknown(json) => json.read_object::<Said>()?.content,
            Self::Diff(_) | Self::Terminal(_) => None,
        }
    }
}

/// What a tool said, or what its server asks the person.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
#[serde(default)]
pub struct Said {
    #[serde(deserialize_with = "lenient::object")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content: Option<ContentBlock>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
#[serde(rename_all = "camelCase")]
pub struct Diff {
    pub path: String,
    /// `None` for a file that was not there.
    pub old_text: Option<String>,
    pub new_text: String,
}

/// A terminal of the client, which Atlas never offers.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
#[serde(rename_all = "camelCase")]
pub struct TerminalShown {
    pub terminal_id: String,
}

/// A file a call says it touches, as the agent wrote it: a claim, not a file found.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
pub struct Location {
    pub path: String,
    #[serde(default, deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<u64>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
#[serde(default)]
pub struct Plan {
    /// `None` when one entry is no object: a plan with a hole counts wrong.
    #[serde(deserialize_with = "lenient::every_object")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub entries: Option<Vec<PlanEntry>>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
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
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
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
    pub meta: Option<Meta>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
pub struct Cost {
    pub amount: Number,
    pub currency: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
#[serde(rename_all = "camelCase", default)]
pub struct SlashCommands {
    #[serde(deserialize_with = "lenient::objects")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub available_commands: Option<Vec<SlashCommand>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
pub struct SlashCommand {
    pub name: String,
    #[serde(default, deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

/// The agent moved the conversation to another mode by itself.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
#[serde(rename_all = "camelCase", default)]
pub struct ModeChange {
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_mode_id: Option<ModeId>,
}

/// The settings a program offers of its own, whole: an update, and the answer to
/// `session/set_config_option`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
#[serde(rename_all = "camelCase", default)]
pub struct ConfigOptions {
    #[serde(deserialize_with = "lenient::objects")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub config_options: Option<Vec<ConfigOption>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
#[serde(rename_all = "camelCase")]
pub struct ConfigOption {
    #[serde(deserialize_with = "lenient::word")]
    pub id: ConfigId,
    #[serde(default, deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub category: Option<ConfigCategory>,
    #[serde(default, deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_value: Option<ConfigValue>,
    #[serde(default, deserialize_with = "lenient::objects")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub options: Option<Vec<ConfigChoice>>,
}

words! {
    pub enum ConfigCategory {
        /// Whether the program asks before it writes.
        "mode" => Mode,
        "model" => Model,
        "model_config" => ModelConfig,
        "thought_level" => ThoughtLevel,
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
pub struct ConfigChoice {
    #[serde(deserialize_with = "lenient::word")]
    pub value: ConfigValue,
    #[serde(default, deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

/// The conversation as the program lists it: its title, and when it last changed.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
#[serde(rename_all = "camelCase", default)]
pub struct SessionInfo {
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(deserialize_with = "lenient::value")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}
