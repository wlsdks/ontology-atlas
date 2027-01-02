//! One line of a Claude Code session file, reduced to the fields the fifth exception names: the
//! record's time and `cwd`, an assistant record's `model` and how many tool uses it holds, and a
//! user record's `<task-notification>` id and status. With the steps read on (`a4745bcf`) it also
//! keeps each tool use's id, name and a closed list of its input's fields, each tool result's id
//! and error mark, a notification's tool-use id, an assistant record's token usage, and of a
//! message from another session the number of the program that sent it. Every
//! other value, message text, a tool result's content, Write `content` and a `prompt` among them,
//! is skipped by the parser and never becomes a string; with the steps read off, no tool name,
//! input or result is read either.

use std::fmt;

use serde::Deserialize;
use serde::de::{DeserializeSeed, Deserializer, IgnoredAny, MapAccess, SeqAccess, Visitor};

use super::super::parse::is_id;
use crate::step_trail::BehindEnd;

const NOTICE_OPENING: &str = "<task-notification>";
/// The statuses a notification was seen to end a subagent or a background command with.
fn end_by(status: &str) -> Option<BehindEnd> {
    match status {
        "completed" => Some(BehindEnd::Completed),
        "failed" => Some(BehindEnd::Failed),
        "killed" | "stopped" => Some(BehindEnd::Stopped),
        _ => None,
    }
}
/// A tool-use id is `toolu_` and 24 characters; anything longer than this is none.
const TOOL_ID_MAX_CHARS: usize = 128;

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
    /// With steps: an assistant record's tool uses, in order.
    pub(crate) uses: Vec<ToolUse>,
    /// With steps: a user record's tool results.
    pub(crate) results: Vec<ToolResult>,
    /// An assistant record that uses no tool: words to the person, or a thought.
    pub(crate) is_answer: bool,
    /// With steps: an assistant record's input, cache-read and cache-creation tokens, summed.
    pub(crate) context_tokens: Option<u64>,
    /// With steps: the program of the session that sent this message, as Claude Code verified it.
    pub(crate) sent_by: Option<u32>,
}

pub(crate) struct TaskEnd {
    pub(crate) id: String,
    /// By one of the seen end statuses; `None`: another value, or none.
    pub(crate) end: Option<BehindEnd>,
    /// With steps: the tool use the notification ends, a background command's.
    pub(crate) tool_use_id: Option<String>,
}

/// A tool use: its id, its name and the fields of its input a step's line may show.
pub(crate) struct ToolUse {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) input: ToolInput,
}

/// The closed list of input fields read; every other key (Write `content`, Edit's strings, a
/// `prompt`) is skipped unread.
#[derive(Default)]
pub(crate) struct ToolInput {
    pub(crate) command: Option<String>,
    pub(crate) description: Option<String>,
    pub(crate) run_in_background: bool,
    pub(crate) file_path: Option<String>,
    pub(crate) notebook_path: Option<String>,
    pub(crate) pattern: Option<String>,
    pub(crate) url: Option<String>,
    pub(crate) query: Option<String>,
    pub(crate) subagent_type: Option<String>,
    /// AskUserQuestion's first question.
    pub(crate) question: Option<String>,
}

pub(crate) struct ToolResult {
    pub(crate) id: String,
    pub(crate) is_error: bool,
}

/// Whether a value read is a usable tool-use id.
fn is_tool_id(text: &str) -> bool {
    !text.is_empty()
        && text.len() <= TOOL_ID_MAX_CHARS
        && text
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

/// One line read; `None` when it is not a JSON record of a form Atlas reads. `steps`: whether the
/// steps read is on. O(line length).
pub(crate) fn read_record(line: &[u8], steps: bool) -> Option<Record> {
    let line = whole_characters::read_or_mend(line, |line| {
        let mut deserializer = serde_json::Deserializer::from_slice(line);
        let read = LineSeed { steps }.deserialize(&mut deserializer)?;
        deserializer.end().map(|()| read)
    })
    .ok()?;
    let mut record = Record {
        at_ms: line
            .timestamp
            .as_deref()
            .and_then(rfc3339_time::Timestamp::parse)
            .map(|at| at.unix_milliseconds()),
        cwd: line.cwd,
        sent_by: line.sent_by,
        ..Record::default()
    };
    let Some(message) = line.message else {
        return Some(record);
    };
    match (line.kind.as_deref(), message.content) {
        (Some("assistant"), content) => {
            record.model = message.model;
            record.context_tokens = message.usage.and_then(Usage::context_tokens);
            if let Some(content) = content {
                record.is_answer = content.tool_uses == 0;
                record.tool_uses = content.tool_uses;
                record.uses = content.uses;
            }
        }
        (Some("user"), Some(content)) => {
            record.task_end = content.notice;
            record.results = content.results;
        }
        _ => {}
    }
    Some(record)
}

/// The id, status and, with steps, tool-use id of a notification's own text; `None` for any
/// other text.
fn task_end(text: &str, steps: bool) -> Option<TaskEnd> {
    let body = text.strip_prefix(NOTICE_OPENING)?;
    let tag = |name: &str| {
        let open = format!("<{name}>");
        let close = format!("</{name}>");
        let from = body.find(&open)? + open.len();
        let rest = body.get(from..)?;
        Some(rest.get(..rest.find(&close)?)?.trim().to_string())
    };
    let id = tag("task-id").filter(|id| is_id(id))?;
    let end = tag("status").and_then(|status| end_by(&status));
    let tool_use_id = steps
        .then(|| tag("tool-use-id"))
        .flatten()
        .filter(|id| is_tool_id(id));
    Some(TaskEnd {
        id,
        end,
        tool_use_id,
    })
}

struct Line {
    kind: Option<String>,
    timestamp: Option<String>,
    cwd: Option<String>,
    message: Option<Message>,
    sent_by: Option<u32>,
}

struct Message {
    model: Option<String>,
    content: Option<Content>,
    usage: Option<Usage>,
}

#[expect(
    clippy::struct_field_names,
    reason = "each name reads clearly where it is used; dropping the shared part makes it vaguer"
)]
/// The token counts of an assistant record; every other key skipped.
#[derive(Deserialize)]
struct Usage {
    input_tokens: Option<u64>,
    cache_read_input_tokens: Option<u64>,
    cache_creation_input_tokens: Option<u64>,
}

impl Usage {
    /// What the model read for this turn: its context. `None` when no count was given.
    fn context_tokens(self) -> Option<u64> {
        let parts = [
            self.input_tokens,
            self.cache_read_input_tokens,
            self.cache_creation_input_tokens,
        ];
        parts.iter().any(Option::is_some).then(|| {
            parts
                .iter()
                .flatten()
                .fold(0u64, |sum, part| sum.saturating_add(*part))
        })
    }
}

/// A message's content: a string, of which only a notification's id and status are kept, or a
/// list of blocks, of which the tool uses are counted and, with steps, read.
#[derive(Default)]
struct Content {
    notice: Option<TaskEnd>,
    tool_uses: usize,
    uses: Vec<ToolUse>,
    results: Vec<ToolResult>,
}

/// Visitors that skip, unread, every value of a form they do not take.
macro_rules! skip_other_forms {
    ($value:ty, $empty:expr) => {
        fn visit_str<E: serde::de::Error>(self, _: &str) -> Result<$value, E> {
            Ok($empty)
        }
        fn visit_bool<E: serde::de::Error>(self, _: bool) -> Result<$value, E> {
            Ok($empty)
        }
        fn visit_i64<E: serde::de::Error>(self, _: i64) -> Result<$value, E> {
            Ok($empty)
        }
        fn visit_u64<E: serde::de::Error>(self, _: u64) -> Result<$value, E> {
            Ok($empty)
        }
        fn visit_f64<E: serde::de::Error>(self, _: f64) -> Result<$value, E> {
            Ok($empty)
        }
        fn visit_unit<E: serde::de::Error>(self) -> Result<$value, E> {
            Ok($empty)
        }
    };
}

/// A string, or nothing for any other value; never fails on a value of another type.
struct Text(Option<String>);

impl<'de> Deserialize<'de> for Text {
    fn deserialize<De: Deserializer<'de>>(deserializer: De) -> Result<Self, De::Error> {
        struct TextVisitor;
        impl<'de> Visitor<'de> for TextVisitor {
            type Value = Text;
            fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
                formatter.write_str("a string")
            }
            fn visit_string<E: serde::de::Error>(self, text: String) -> Result<Text, E> {
                Ok(Text(Some(text)))
            }
            fn visit_borrowed_str<E: serde::de::Error>(self, text: &'de str) -> Result<Text, E> {
                Ok(Text(Some(text.to_string())))
            }
            fn visit_str<E: serde::de::Error>(self, text: &str) -> Result<Text, E> {
                Ok(Text(Some(text.to_string())))
            }
            fn visit_bool<E: serde::de::Error>(self, _: bool) -> Result<Text, E> {
                Ok(Text(None))
            }
            fn visit_i64<E: serde::de::Error>(self, _: i64) -> Result<Text, E> {
                Ok(Text(None))
            }
            fn visit_u64<E: serde::de::Error>(self, _: u64) -> Result<Text, E> {
                Ok(Text(None))
            }
            fn visit_f64<E: serde::de::Error>(self, _: f64) -> Result<Text, E> {
                Ok(Text(None))
            }
            fn visit_unit<E: serde::de::Error>(self) -> Result<Text, E> {
                Ok(Text(None))
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Text, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(Text(None))
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Text, A::Error> {
                while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
                Ok(Text(None))
            }
        }
        deserializer.deserialize_any(TextVisitor)
    }
}

/// A map's key as a string, so keys are matched without a fixed type.
struct Key(String);

impl<'de> Deserialize<'de> for Key {
    fn deserialize<De: Deserializer<'de>>(deserializer: De) -> Result<Self, De::Error> {
        struct KeyVisitor;
        impl Visitor<'_> for KeyVisitor {
            type Value = Key;
            fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
                formatter.write_str("a key")
            }
            fn visit_str<E: serde::de::Error>(self, key: &str) -> Result<Key, E> {
                Ok(Key(key.to_string()))
            }
        }
        deserializer.deserialize_identifier(KeyVisitor)
    }
}

struct LineSeed {
    steps: bool,
}

impl<'de> DeserializeSeed<'de> for LineSeed {
    type Value = Line;
    fn deserialize<De: Deserializer<'de>>(self, deserializer: De) -> Result<Line, De::Error> {
        deserializer.deserialize_map(self)
    }
}

impl<'de> Visitor<'de> for LineSeed {
    type Value = Line;

    fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
        formatter.write_str("a session record")
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Line, A::Error> {
        let mut line = Line {
            kind: None,
            timestamp: None,
            cwd: None,
            message: None,
            sent_by: None,
        };
        while let Some(Key(key)) = map.next_key::<Key>()? {
            match key.as_str() {
                "type" => line.kind = map.next_value::<Text>()?.0,
                "timestamp" => line.timestamp = map.next_value::<Text>()?.0,
                "cwd" => line.cwd = map.next_value::<Text>()?.0,
                "message" => {
                    line.message = map.next_value_seed(MessageSeed { steps: self.steps })?;
                }
                "origin" if self.steps => line.sent_by = map.next_value::<Origin>()?.sender(),
                "attachment" if self.steps => {
                    line.sent_by = map.next_value::<Attachment>()?.0.sender();
                }
                _ => {
                    map.next_value::<IgnoredAny>()?;
                }
            }
        }
        Ok(line)
    }
}

struct MessageSeed {
    steps: bool,
}

impl<'de> DeserializeSeed<'de> for MessageSeed {
    type Value = Option<Message>;
    fn deserialize<De: Deserializer<'de>>(
        self,
        deserializer: De,
    ) -> Result<Option<Message>, De::Error> {
        deserializer.deserialize_any(self)
    }
}

impl<'de> Visitor<'de> for MessageSeed {
    type Value = Option<Message>;

    fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
        formatter.write_str("a message")
    }

    skip_other_forms!(Option<Message>, None);

    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Option<Message>, A::Error> {
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(None)
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Option<Message>, A::Error> {
        let mut message = Message {
            model: None,
            content: None,
            usage: None,
        };
        while let Some(Key(key)) = map.next_key::<Key>()? {
            match key.as_str() {
                "model" => message.model = map.next_value::<Text>()?.0,
                "content" => {
                    message.content = Some(map.next_value_seed(ContentSeed { steps: self.steps })?);
                }
                "usage" if self.steps => {
                    let value = map.next_value::<serde_json::Value>()?;
                    message.usage = serde_json::from_value::<Usage>(value).ok();
                }
                _ => {
                    map.next_value::<IgnoredAny>()?;
                }
            }
        }
        Ok(Some(message))
    }
}

struct ContentSeed {
    steps: bool,
}

impl<'de> DeserializeSeed<'de> for ContentSeed {
    type Value = Content;
    fn deserialize<De: Deserializer<'de>>(self, deserializer: De) -> Result<Content, De::Error> {
        deserializer.deserialize_any(self)
    }
}

impl<'de> Visitor<'de> for ContentSeed {
    type Value = Content;

    fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
        formatter.write_str("a message's content")
    }

    fn visit_str<E: serde::de::Error>(self, text: &str) -> Result<Content, E> {
        Ok(Content {
            notice: task_end(text, self.steps),
            ..Content::default()
        })
    }

    fn visit_bool<E: serde::de::Error>(self, _: bool) -> Result<Content, E> {
        Ok(Content::default())
    }

    fn visit_i64<E: serde::de::Error>(self, _: i64) -> Result<Content, E> {
        Ok(Content::default())
    }

    fn visit_u64<E: serde::de::Error>(self, _: u64) -> Result<Content, E> {
        Ok(Content::default())
    }

    fn visit_f64<E: serde::de::Error>(self, _: f64) -> Result<Content, E> {
        Ok(Content::default())
    }

    fn visit_unit<E: serde::de::Error>(self) -> Result<Content, E> {
        Ok(Content::default())
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut blocks: A) -> Result<Content, A::Error> {
        let mut content = Content::default();
        while let Some(block) = blocks.next_element_seed(BlockSeed { steps: self.steps })? {
            match block {
                Block::ToolUse(tool_use) => {
                    content.tool_uses += 1;
                    content.uses.extend(tool_use.map(|tool_use| *tool_use));
                }
                Block::ToolResult(result) => content.results.extend(result),
                Block::Other => {}
            }
        }
        Ok(content)
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Content, A::Error> {
        while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
        Ok(Content::default())
    }
}

/// A content block. Without steps only its `type` is read; with steps also a tool use's id, name
/// and input fields and a tool result's id and error mark. A result's content is never read.
enum Block {
    /// With steps, the use read; `None` without steps or when its id or name is unusable.
    ToolUse(Option<Box<ToolUse>>),
    ToolResult(Option<ToolResult>),
    Other,
}

struct BlockSeed {
    steps: bool,
}

impl<'de> DeserializeSeed<'de> for BlockSeed {
    type Value = Block;
    fn deserialize<De: Deserializer<'de>>(self, deserializer: De) -> Result<Block, De::Error> {
        deserializer.deserialize_any(self)
    }
}

impl<'de> Visitor<'de> for BlockSeed {
    type Value = Block;

    fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
        formatter.write_str("a content block")
    }

    skip_other_forms!(Block, Block::Other);

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Block, A::Error> {
        let mut kind = None;
        let mut id = None;
        let mut name = None;
        let mut input = None;
        let mut tool_use_id = None;
        let mut is_error = false;
        while let Some(Key(key)) = map.next_key::<Key>()? {
            match key.as_str() {
                "type" => kind = map.next_value::<Text>()?.0,
                "id" if self.steps => id = map.next_value::<Text>()?.0,
                "name" if self.steps => name = map.next_value::<Text>()?.0,
                "input" if self.steps => input = Some(map.next_value::<InputFields>()?.0),
                "tool_use_id" if self.steps => tool_use_id = map.next_value::<Text>()?.0,
                "is_error" if self.steps => is_error = map.next_value::<Flag>()?.0,
                _ => {
                    map.next_value::<IgnoredAny>()?;
                }
            }
        }
        Ok(match kind.as_deref() {
            Some("tool_use") => Block::ToolUse(
                id.filter(|id| is_tool_id(id))
                    .zip(name.filter(|name| !name.is_empty()))
                    .map(|(id, name)| {
                        Box::new(ToolUse {
                            id,
                            name,
                            input: input.unwrap_or_default(),
                        })
                    }),
            ),
            Some("tool_result") => Block::ToolResult(
                tool_use_id
                    .filter(|id| is_tool_id(id))
                    .map(|id| ToolResult { id, is_error }),
            ),
            _ => Block::Other,
        })
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Block, A::Error> {
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(Block::Other)
    }
}

/// `true` only for a JSON `true`; any other value is skipped unread.
struct Flag(bool);

impl<'de> Deserialize<'de> for Flag {
    fn deserialize<De: Deserializer<'de>>(deserializer: De) -> Result<Self, De::Error> {
        struct FlagVisitor;
        impl<'de> Visitor<'de> for FlagVisitor {
            type Value = Flag;
            fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
                formatter.write_str("a boolean")
            }
            fn visit_bool<E: serde::de::Error>(self, value: bool) -> Result<Flag, E> {
                Ok(Flag(value))
            }
            fn visit_str<E: serde::de::Error>(self, _: &str) -> Result<Flag, E> {
                Ok(Flag(false))
            }
            fn visit_i64<E: serde::de::Error>(self, _: i64) -> Result<Flag, E> {
                Ok(Flag(false))
            }
            fn visit_u64<E: serde::de::Error>(self, _: u64) -> Result<Flag, E> {
                Ok(Flag(false))
            }
            fn visit_f64<E: serde::de::Error>(self, _: f64) -> Result<Flag, E> {
                Ok(Flag(false))
            }
            fn visit_unit<E: serde::de::Error>(self) -> Result<Flag, E> {
                Ok(Flag(false))
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Flag, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(Flag(false))
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Flag, A::Error> {
                while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
                Ok(Flag(false))
            }
        }
        deserializer.deserialize_any(FlagVisitor)
    }
}

/// Where a message came from; its words, its sender's name and address are skipped unread.
#[derive(Default)]
struct Origin {
    is_session: bool,
    is_verified: bool,
    pid: Option<u32>,
}

impl Origin {
    /// Only where Claude Code itself checked which program of this computer sent it.
    fn sender(self) -> Option<u32> {
        self.pid.filter(|_| self.is_session && self.is_verified)
    }
}

impl<'de> Deserialize<'de> for Origin {
    fn deserialize<De: Deserializer<'de>>(deserializer: De) -> Result<Self, De::Error> {
        struct OriginVisitor;
        impl<'de> Visitor<'de> for OriginVisitor {
            type Value = Origin;
            fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
                formatter.write_str("where a message came from")
            }
            skip_other_forms!(Origin, Origin::default());
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Origin, A::Error> {
                let mut origin = Origin::default();
                while let Some(Key(key)) = map.next_key::<Key>()? {
                    match key.as_str() {
                        "kind" => {
                            origin.is_session =
                                map.next_value::<Text>()?.0.as_deref() == Some("peer");
                        }
                        "verifiedLocal" => origin.is_verified = map.next_value::<Flag>()?.0,
                        "verifiedPeerPid" => origin.pid = map.next_value::<Number>()?.0,
                        _ => {
                            map.next_value::<IgnoredAny>()?;
                        }
                    }
                }
                Ok(origin)
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Origin, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(Origin::default())
            }
        }
        deserializer.deserialize_any(OriginVisitor)
    }
}

/// A message that came while the agent worked stands in a record of its own; only its origin is read.
struct Attachment(Origin);

impl<'de> Deserialize<'de> for Attachment {
    fn deserialize<De: Deserializer<'de>>(deserializer: De) -> Result<Self, De::Error> {
        struct AttachmentVisitor;
        impl<'de> Visitor<'de> for AttachmentVisitor {
            type Value = Attachment;
            fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
                formatter.write_str("an attachment")
            }
            skip_other_forms!(Attachment, Attachment(Origin::default()));
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Attachment, A::Error> {
                let mut origin = Origin::default();
                while let Some(Key(key)) = map.next_key::<Key>()? {
                    if key == "origin" {
                        origin = map.next_value::<Origin>()?;
                    } else {
                        map.next_value::<IgnoredAny>()?;
                    }
                }
                Ok(Attachment(origin))
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Attachment, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(Attachment(Origin::default()))
            }
        }
        deserializer.deserialize_any(AttachmentVisitor)
    }
}

/// A process number; any other value is skipped unread.
struct Number(Option<u32>);

impl<'de> Deserialize<'de> for Number {
    fn deserialize<De: Deserializer<'de>>(deserializer: De) -> Result<Self, De::Error> {
        struct NumberVisitor;
        impl<'de> Visitor<'de> for NumberVisitor {
            type Value = Number;
            fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
                formatter.write_str("a process number")
            }
            fn visit_u64<E: serde::de::Error>(self, value: u64) -> Result<Number, E> {
                Ok(Number(u32::try_from(value).ok()))
            }
            fn visit_i64<E: serde::de::Error>(self, _: i64) -> Result<Number, E> {
                Ok(Number(None))
            }
            fn visit_f64<E: serde::de::Error>(self, _: f64) -> Result<Number, E> {
                Ok(Number(None))
            }
            fn visit_bool<E: serde::de::Error>(self, _: bool) -> Result<Number, E> {
                Ok(Number(None))
            }
            fn visit_str<E: serde::de::Error>(self, _: &str) -> Result<Number, E> {
                Ok(Number(None))
            }
            fn visit_unit<E: serde::de::Error>(self) -> Result<Number, E> {
                Ok(Number(None))
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Number, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(Number(None))
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Number, A::Error> {
                while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
                Ok(Number(None))
            }
        }
        deserializer.deserialize_any(NumberVisitor)
    }
}

/// A tool's input: the closed list of fields, every other key skipped unread.
struct InputFields(ToolInput);

impl<'de> Deserialize<'de> for InputFields {
    fn deserialize<De: Deserializer<'de>>(deserializer: De) -> Result<Self, De::Error> {
        struct InputVisitor;
        impl<'de> Visitor<'de> for InputVisitor {
            type Value = InputFields;
            fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
                formatter.write_str("a tool's input")
            }
            skip_other_forms!(InputFields, InputFields(ToolInput::default()));
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<InputFields, A::Error> {
                let mut input = ToolInput::default();
                while let Some(Key(key)) = map.next_key::<Key>()? {
                    let field = match key.as_str() {
                        "command" => &mut input.command,
                        "description" => &mut input.description,
                        "file_path" => &mut input.file_path,
                        "notebook_path" => &mut input.notebook_path,
                        "pattern" => &mut input.pattern,
                        "url" => &mut input.url,
                        "query" => &mut input.query,
                        "subagent_type" => &mut input.subagent_type,
                        "run_in_background" => {
                            input.run_in_background = map.next_value::<Flag>()?.0;
                            continue;
                        }
                        "questions" => {
                            input.question = map.next_value::<FirstQuestion>()?.0;
                            continue;
                        }
                        _ => {
                            map.next_value::<IgnoredAny>()?;
                            continue;
                        }
                    };
                    *field = map.next_value::<Text>()?.0;
                }
                Ok(InputFields(input))
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<InputFields, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(InputFields(ToolInput::default()))
            }
        }
        deserializer.deserialize_any(InputVisitor)
    }
}

/// The `question` of the first entry of AskUserQuestion's `questions`; the rest skipped unread.
struct FirstQuestion(Option<String>);

impl<'de> Deserialize<'de> for FirstQuestion {
    fn deserialize<De: Deserializer<'de>>(deserializer: De) -> Result<Self, De::Error> {
        struct QuestionsVisitor;
        impl<'de> Visitor<'de> for QuestionsVisitor {
            type Value = FirstQuestion;
            fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
                formatter.write_str("a list of questions")
            }
            skip_other_forms!(FirstQuestion, FirstQuestion(None));
            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<FirstQuestion, A::Error> {
                let first = seq.next_element::<QuestionText>()?.and_then(|text| text.0);
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(FirstQuestion(first))
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<FirstQuestion, A::Error> {
                while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
                Ok(FirstQuestion(None))
            }
        }
        deserializer.deserialize_any(QuestionsVisitor)
    }
}

/// One question's `question`; its options and every other key skipped unread.
struct QuestionText(Option<String>);

impl<'de> Deserialize<'de> for QuestionText {
    fn deserialize<De: Deserializer<'de>>(deserializer: De) -> Result<Self, De::Error> {
        struct QuestionVisitor;
        impl<'de> Visitor<'de> for QuestionVisitor {
            type Value = QuestionText;
            fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
                formatter.write_str("a question")
            }
            skip_other_forms!(QuestionText, QuestionText(None));
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<QuestionText, A::Error> {
                let mut question = None;
                while let Some(Key(key)) = map.next_key::<Key>()? {
                    if key == "question" {
                        question = map.next_value::<Text>()?.0;
                    } else {
                        map.next_value::<IgnoredAny>()?;
                    }
                }
                Ok(QuestionText(question))
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<QuestionText, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(QuestionText(None))
            }
        }
        deserializer.deserialize_any(QuestionVisitor)
    }
}
