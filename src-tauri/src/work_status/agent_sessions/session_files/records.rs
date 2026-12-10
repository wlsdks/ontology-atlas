//! One line of a Claude Code session file, reduced to the fields the fifth exception names: the
//! record's time and `cwd`, an assistant record's `model` and how many tool uses it holds, and a
//! user record's `<task-notification>` id and status. Every other value, message text, tool
//! inputs and tool results among them, is skipped by the parser and never becomes a string.

use std::fmt;

use serde::de::{Deserializer, IgnoredAny, MapAccess, SeqAccess, Visitor};
use serde::Deserialize;

use super::super::parse::is_id;

const NOTICE_OPENING: &str = "<task-notification>";
/// The statuses a notification was seen to end a subagent with.
const END_STATUSES: [&str; 4] = ["completed", "failed", "killed", "stopped"];

#[derive(Default)]
pub(crate) struct Record {
    pub(crate) at_ms: Option<i64>,
    pub(crate) cwd: Option<String>,
    /// An assistant record's model, as written.
    pub(crate) model: Option<String>,
    /// How many tool uses an assistant record holds.
    pub(crate) tool_uses: usize,
    /// A user record whose own text is a task notification.
    pub(crate) task_end: Option<TaskEnd>,
}

pub(crate) struct TaskEnd {
    pub(crate) id: String,
    /// One of the seen end statuses; `false`: another value, or none.
    pub(crate) known_status: bool,
}

#[derive(Deserialize)]
struct Line {
    #[serde(rename = "type")]
    kind: Option<String>,
    timestamp: Option<String>,
    cwd: Option<String>,
    message: Option<Message>,
}

#[derive(Deserialize)]
struct Message {
    model: Option<String>,
    content: Option<Content>,
}

/// A message's content: a string, of which only a notification's id and status are kept, or a
/// list of blocks, of which only the tool uses are counted.
#[derive(Default)]
struct Content {
    notice: Option<TaskEnd>,
    tool_uses: usize,
}

/// One line read; `None` when it is not a JSON record of a form Atlas reads. O(line length).
pub(crate) fn read_record(line: &[u8]) -> Option<Record> {
    let line: Line = serde_json::from_slice(line).ok()?;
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

impl<'de> Deserialize<'de> for Content {
    fn deserialize<De: Deserializer<'de>>(deserializer: De) -> Result<Self, De::Error> {
        deserializer.deserialize_any(ContentVisitor)
    }
}

struct ContentVisitor;

impl<'de> Visitor<'de> for ContentVisitor {
    type Value = Content;

    fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
        formatter.write_str("a message's content")
    }

    fn visit_str<E: serde::de::Error>(self, text: &str) -> Result<Self::Value, E> {
        Ok(Content {
            notice: task_end(text),
            tool_uses: 0,
        })
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut blocks: A) -> Result<Self::Value, A::Error> {
        let mut tool_uses = 0;
        while let Some(block) = blocks.next_element::<Block>()? {
            tool_uses += usize::from(block.0);
        }
        Ok(Content {
            notice: None,
            tool_uses,
        })
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
        Ok(Content::default())
    }

    fn visit_unit<E: serde::de::Error>(self) -> Result<Self::Value, E> {
        Ok(Content::default())
    }
}

/// A content block: whether it is a tool use. Its name, input and every other value are skipped.
struct Block(bool);

impl<'de> Deserialize<'de> for Block {
    fn deserialize<De: Deserializer<'de>>(deserializer: De) -> Result<Self, De::Error> {
        deserializer.deserialize_any(BlockVisitor)
    }
}

struct BlockVisitor;

impl<'de> Visitor<'de> for BlockVisitor {
    type Value = Block;

    fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
        formatter.write_str("a content block")
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        let mut is_tool_use = false;
        while let Some(key) = map.next_key::<BlockKey>()? {
            match key {
                BlockKey::Type => is_tool_use = map.next_value::<String>()? == "tool_use",
                BlockKey::Other => {
                    map.next_value::<IgnoredAny>()?;
                }
            }
        }
        Ok(Block(is_tool_use))
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(Block(false))
    }

    fn visit_str<E: serde::de::Error>(self, _: &str) -> Result<Self::Value, E> {
        Ok(Block(false))
    }
}

enum BlockKey {
    Type,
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
                Ok(if key == "type" {
                    BlockKey::Type
                } else {
                    BlockKey::Other
                })
            }
        }
        deserializer.deserialize_identifier(KeyVisitor)
    }
}
