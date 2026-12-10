//! One line of a Claude Code session file, reduced to the fields the fifth exception names: the
//! record's time and `cwd`, an assistant record's `model` and tool uses, and a user record's
//! `<task-notification>` id and status. Every other value, message text and tool results among
//! them, is skipped by the parser and never becomes a string. Of a tool's input only the one
//! field its tool has on a closed list is read, and only while the caller asks for it.

use std::fmt;
use std::marker::PhantomData;

use serde::de::{DeserializeSeed, Deserializer, IgnoredAny, MapAccess, SeqAccess, Visitor};
use serde::Deserialize;

use super::super::parse::is_id;

const NOTICE_OPENING: &str = "<task-notification>";
/// The statuses a notification was seen to end a subagent with.
const END_STATUSES: [&str; 4] = ["completed", "failed", "killed", "stopped"];

/// The one input field each listed tool shows; any other tool, MCP tools included, shows its name.
pub(crate) fn detail_field(tool: &str) -> Option<&'static str> {
    match tool {
        "Bash" => Some("command"),
        "Read" | "Edit" | "Write" | "MultiEdit" => Some("file_path"),
        "NotebookEdit" => Some("notebook_path"),
        "Grep" | "Glob" => Some("pattern"),
        "WebFetch" => Some("url"),
        "WebSearch" => Some("query"),
        "Task" | "Agent" => Some("subagent_type"),
        _ => None,
    }
}

#[derive(Default)]
pub(crate) struct Record {
    pub(crate) at_ms: Option<i64>,
    pub(crate) cwd: Option<String>,
    /// An assistant record's model, as written.
    pub(crate) model: Option<String>,
    /// An assistant record's tool uses, in order.
    pub(crate) tool_uses: Vec<ToolUse>,
    /// A user record whose own text is a task notification.
    pub(crate) task_end: Option<TaskEnd>,
}

pub(crate) struct ToolUse {
    pub(crate) tool: String,
    /// The tool's listed field, only when asked for and the tool has one.
    pub(crate) detail: Option<String>,
}

pub(crate) struct TaskEnd {
    pub(crate) id: String,
    /// One of the seen end statuses; `false`: another value, or none.
    pub(crate) known_status: bool,
}

/// Whether a read keeps a tool's listed field.
pub(crate) trait DetailMode {
    const KEEPS_DETAIL: bool;
}
pub(crate) struct WithDetail;
pub(crate) struct WithoutDetail;
impl DetailMode for WithDetail {
    const KEEPS_DETAIL: bool = true;
}
impl DetailMode for WithoutDetail {
    const KEEPS_DETAIL: bool = false;
}

#[derive(Deserialize)]
#[serde(bound = "")]
struct Line<D: DetailMode> {
    #[serde(rename = "type")]
    kind: Option<String>,
    timestamp: Option<String>,
    cwd: Option<String>,
    message: Option<Message<D>>,
}

#[derive(Deserialize)]
#[serde(bound = "")]
struct Message<D: DetailMode> {
    model: Option<String>,
    content: Option<Content<D>>,
}

/// A message's content: a string, of which only a notification's id and status are kept, or a
/// list of blocks, of which only tool uses are kept.
struct Content<D> {
    notice: Option<TaskEnd>,
    tool_uses: Vec<ToolUse>,
    mode: PhantomData<D>,
}

/// One line read; `None` when it is not a JSON record of a form Atlas reads. O(line length).
pub(crate) fn read_record<D: DetailMode>(line: &[u8]) -> Option<Record> {
    let line: Line<D> = serde_json::from_slice(line).ok()?;
    let kind = line.kind.as_deref();
    let mut record = Record {
        at_ms: line
            .timestamp
            .as_deref()
            .and_then(crate::rfc3339::Timestamp::parse)
            .map(|at| at.unix_seconds() * 1000),
        cwd: line.cwd,
        ..Record::default()
    };
    let Some(message) = line.message else {
        return Some(record);
    };
    match (kind, message.content) {
        (Some("assistant"), content) => {
            record.model = message.model;
            record.tool_uses = content.map(|content| content.tool_uses).unwrap_or_default();
        }
        (Some("user"), Some(content)) => record.task_end = content.notice,
        _ => {}
    }
    Some(record)
}

/// The id and status of a notification's own text; `None` for any other text.
fn task_end(text: &str) -> Option<TaskEnd> {
    let body = text.strip_prefix(NOTICE_OPENING)?;
    let tag = |name: &str| {
        let open = format!("<{name}>");
        let close = format!("</{name}>");
        let from = body.find(&open)? + open.len();
        let rest = body.get(from..)?;
        Some(rest.get(..rest.find(&close)?)?.trim().to_string())
    };
    let id = tag("task-id").filter(|id| is_id(id))?;
    let known_status = tag("status").is_some_and(|status| END_STATUSES.contains(&status.as_str()));
    Some(TaskEnd { id, known_status })
}

impl<'de, D: DetailMode> Deserialize<'de> for Content<D> {
    fn deserialize<De: Deserializer<'de>>(deserializer: De) -> Result<Self, De::Error> {
        deserializer.deserialize_any(ContentVisitor::<D>(PhantomData))
    }
}

struct ContentVisitor<D>(PhantomData<D>);

impl<'de, D: DetailMode> Visitor<'de> for ContentVisitor<D> {
    type Value = Content<D>;

    fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
        formatter.write_str("a message's content")
    }

    fn visit_str<E: serde::de::Error>(self, text: &str) -> Result<Self::Value, E> {
        Ok(Content {
            notice: task_end(text),
            tool_uses: vec![],
            mode: PhantomData,
        })
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut blocks: A) -> Result<Self::Value, A::Error> {
        let mut tool_uses = vec![];
        while let Some(block) = blocks.next_element::<Block<D>>()? {
            if let Some(tool_use) = block.0 {
                tool_uses.push(tool_use);
            }
        }
        Ok(Content {
            notice: None,
            tool_uses,
            mode: PhantomData,
        })
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
        Ok(self.nothing())
    }

    fn visit_unit<E: serde::de::Error>(self) -> Result<Self::Value, E> {
        Ok(self.nothing())
    }
}

impl<D> ContentVisitor<D> {
    fn nothing(self) -> Content<D> {
        Content {
            notice: None,
            tool_uses: vec![],
            mode: PhantomData,
        }
    }
}

/// A content block; `Some` only for a tool use with a name.
struct Block<D>(Option<ToolUse>, PhantomData<D>);

impl<'de, D: DetailMode> Deserialize<'de> for Block<D> {
    fn deserialize<De: Deserializer<'de>>(deserializer: De) -> Result<Self, De::Error> {
        deserializer.deserialize_any(BlockVisitor::<D>(PhantomData))
    }
}

struct BlockVisitor<D>(PhantomData<D>);

impl<'de, D: DetailMode> Visitor<'de> for BlockVisitor<D> {
    type Value = Block<D>;

    fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
        formatter.write_str("a content block")
    }

    /// Claude Code writes `type` and `name` before `input`; an input that comes before its name is
    /// skipped, so no field is read before its tool is known.
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        let mut is_tool_use = false;
        let mut tool: Option<String> = None;
        let mut detail: Option<String> = None;
        while let Some(key) = map.next_key::<BlockKey>()? {
            match key {
                BlockKey::Type => is_tool_use = map.next_value::<String>()? == "tool_use",
                BlockKey::Name => tool = Some(map.next_value::<String>()?),
                BlockKey::Input => {
                    let field = tool.as_deref().and_then(detail_field);
                    match field.filter(|_| D::KEEPS_DETAIL) {
                        Some(field) => detail = map.next_value_seed(FieldSeed(field))?,
                        None => {
                            map.next_value::<IgnoredAny>()?;
                        }
                    }
                }
                BlockKey::Other => {
                    map.next_value::<IgnoredAny>()?;
                }
            }
        }
        let tool_use = tool
            .filter(|_| is_tool_use)
            .map(|tool| ToolUse { tool, detail });
        Ok(Block(tool_use, PhantomData))
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(Block(None, PhantomData))
    }

    fn visit_str<E: serde::de::Error>(self, _: &str) -> Result<Self::Value, E> {
        Ok(Block(None, PhantomData))
    }
}

enum BlockKey {
    Type,
    Name,
    Input,
    Other,
}

impl<'de> Deserialize<'de> for BlockKey {
    fn deserialize<De: Deserializer<'de>>(deserializer: De) -> Result<Self, De::Error> {
        struct KeyVisitor;
        impl Visitor<'_> for KeyVisitor {
            type Value = BlockKey;
            fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
                formatter.write_str("a key")
            }
            fn visit_str<E: serde::de::Error>(self, key: &str) -> Result<BlockKey, E> {
                Ok(match key {
                    "type" => BlockKey::Type,
                    "name" => BlockKey::Name,
                    "input" => BlockKey::Input,
                    _ => BlockKey::Other,
                })
            }
        }
        deserializer.deserialize_identifier(KeyVisitor)
    }
}

/// Reads one named string field of a tool's input and skips every other.
struct FieldSeed(&'static str);

impl<'de> DeserializeSeed<'de> for FieldSeed {
    type Value = Option<String>;

    fn deserialize<De: Deserializer<'de>>(
        self,
        deserializer: De,
    ) -> Result<Self::Value, De::Error> {
        deserializer.deserialize_any(self)
    }
}

impl<'de> Visitor<'de> for FieldSeed {
    type Value = Option<String>;

    fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
        formatter.write_str("a tool's input")
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        let mut found = None;
        while let Some(key) = map.next_key::<FieldKey>()? {
            if key.0 == Some(self.0) && found.is_none() {
                found = map.next_value::<MaybeString>()?.0;
            } else {
                map.next_value::<IgnoredAny>()?;
            }
        }
        Ok(found)
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(None)
    }

    fn visit_str<E: serde::de::Error>(self, _: &str) -> Result<Self::Value, E> {
        Ok(None)
    }

    fn visit_unit<E: serde::de::Error>(self) -> Result<Self::Value, E> {
        Ok(None)
    }
}

/// A key of a tool's input, matched against the listed fields without keeping any other.
struct FieldKey(Option<&'static str>);

impl<'de> Deserialize<'de> for FieldKey {
    fn deserialize<De: Deserializer<'de>>(deserializer: De) -> Result<Self, De::Error> {
        struct KeyVisitor;
        impl Visitor<'_> for KeyVisitor {
            type Value = FieldKey;
            fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
                formatter.write_str("a key")
            }
            fn visit_str<E: serde::de::Error>(self, key: &str) -> Result<FieldKey, E> {
                const LISTED: [&str; 7] = [
                    "command",
                    "file_path",
                    "notebook_path",
                    "pattern",
                    "url",
                    "query",
                    "subagent_type",
                ];
                Ok(FieldKey(LISTED.into_iter().find(|listed| *listed == key)))
            }
        }
        deserializer.deserialize_identifier(KeyVisitor)
    }
}

/// A string value, or nothing for a value of any other kind, which is skipped.
struct MaybeString(Option<String>);

impl<'de> Deserialize<'de> for MaybeString {
    fn deserialize<De: Deserializer<'de>>(deserializer: De) -> Result<Self, De::Error> {
        struct ValueVisitor;
        impl<'de> Visitor<'de> for ValueVisitor {
            type Value = MaybeString;
            fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
                formatter.write_str("a value")
            }
            fn visit_str<E: serde::de::Error>(self, text: &str) -> Result<MaybeString, E> {
                Ok(MaybeString(Some(text.to_string())))
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<MaybeString, A::Error> {
                while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
                Ok(MaybeString(None))
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<MaybeString, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(MaybeString(None))
            }
            fn visit_bool<E: serde::de::Error>(self, _: bool) -> Result<MaybeString, E> {
                Ok(MaybeString(None))
            }
            fn visit_i64<E: serde::de::Error>(self, _: i64) -> Result<MaybeString, E> {
                Ok(MaybeString(None))
            }
            fn visit_u64<E: serde::de::Error>(self, _: u64) -> Result<MaybeString, E> {
                Ok(MaybeString(None))
            }
            fn visit_f64<E: serde::de::Error>(self, _: f64) -> Result<MaybeString, E> {
                Ok(MaybeString(None))
            }
            fn visit_unit<E: serde::de::Error>(self) -> Result<MaybeString, E> {
                Ok(MaybeString(None))
            }
        }
        deserializer.deserialize_any(ValueVisitor)
    }
}
