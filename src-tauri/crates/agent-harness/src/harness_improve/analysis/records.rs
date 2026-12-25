//! The allow-list of what a session line may hand the reader. Every other key is skipped by serde
//! without being kept; text a key may carry is measured or compared while it is parsed and dropped:
//! a tool result becomes its length, a user message whether it looks typed, a name `other` when it
//! is outside `[A-Za-z0-9_.:-]{1,128}`. Only a Bash command and the session id outlive their
//! visitor, as owned strings the reader hashes and drops at once.

use answer_format::number;
use serde::Deserialize;
use serde::de::{Deserializer, IgnoredAny, MapAccess, SeqAccess, Visitor};
use std::fmt;

/// What a tool, hook or subagent name becomes when it is not a plain identifier.
pub(super) const OTHER: &str = "other";

/// Keeps `name` only when it is `[A-Za-z0-9_.:-]{1,128}`, so a path or text in a name never lands
/// in the ledger.
pub(super) fn plain_name(name: &str) -> String {
    let plain = !name.is_empty()
        && name.len() <= 128
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'.' | b':' | b'-'));
    if plain {
        name.to_owned()
    } else {
        OTHER.to_owned()
    }
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub(super) struct Line {
    #[serde(rename = "type")]
    pub kind: Option<Word>,
    pub subtype: Option<Word>,
    pub timestamp: Option<Word>,
    #[serde(rename = "sessionId")]
    pub session_id: Option<Word>,
    /// An `agent-setting` record's agent type: an agent-teams teammate's first line.
    #[serde(rename = "agentSetting")]
    pub agent_setting: Option<Name>,
    #[serde(rename = "isMeta")]
    pub is_meta: Option<Flag>,
    #[serde(rename = "isCompactSummary")]
    pub compact_summary: Option<Flag>,
    #[serde(rename = "durationMs")]
    pub duration_ms: Option<Number>,
    pub origin: Option<Origin>,
    #[serde(deserialize_with = "lenient")]
    pub message: Option<Message>,
    #[serde(deserialize_with = "lenient")]
    pub attachment: Option<Attachment>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub(super) struct Message {
    pub id: Option<Word>,
    pub usage: Option<Usage>,
    pub content: Option<Content>,
}

#[expect(
    clippy::struct_field_names,
    reason = "each name reads clearly where it is used; dropping the shared part makes it vaguer"
)]
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub(super) struct Usage {
    pub input_tokens: Option<Number>,
    pub cache_read_input_tokens: Option<Number>,
    pub cache_creation_input_tokens: Option<Number>,
    pub output_tokens: Option<Number>,
}

impl Usage {
    /// A turn's context, `None` when `input_tokens` is missing: the other two default to zero, as
    /// the token script reads them.
    pub fn context(&self) -> Option<u64> {
        let input = Number::value(self.input_tokens.as_ref())?;
        let read = Number::value(self.cache_read_input_tokens.as_ref()).unwrap_or(0.0);
        let created = Number::value(self.cache_creation_input_tokens.as_ref()).unwrap_or(0.0);
        Some(whole((input + read + created).min(MAX_NUMBER)))
    }

    pub fn output(&self) -> u64 {
        whole(Number::value(self.output_tokens.as_ref()).unwrap_or(0.0))
    }
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub(super) struct Attachment {
    #[serde(rename = "type")]
    pub kind: Option<Word>,
    #[serde(rename = "hookName")]
    pub hook_name: Option<Name>,
    #[serde(rename = "durationMs")]
    pub duration_ms: Option<Number>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub(super) struct Block {
    #[serde(rename = "type")]
    pub kind: Option<Word>,
    pub id: Option<Word>,
    pub name: Option<Name>,
    pub input: Option<Input>,
    pub tool_use_id: Option<Word>,
    pub content: Option<TextLength>,
    pub text: Option<TextHead>,
}

/// A message's content: the head of a string, or its blocks.
#[derive(Debug)]
pub(super) enum Content {
    Text(TextHead),
    Blocks(Vec<Block>),
    Other,
}

/// Whether a text begins with `<` (a command or reminder, not a typed message) and is not empty.
/// Only the first character is looked at.
#[derive(Debug, Clone, Copy, Default)]
pub(super) struct TextHead {
    pub tagged: bool,
    pub empty: bool,
}

impl TextHead {
    pub fn typed(self) -> bool {
        !self.tagged && !self.empty
    }
}

/// A tool result's length in characters: a string, or the `text` of its blocks.
#[derive(Debug, Clone, Copy, Default)]
pub(super) struct TextLength(pub u64);

/// A tool call's input: a Bash command, held only until it is hashed, and `run_in_background`.
#[derive(Debug, Default)]
pub(super) struct Input {
    pub command: Option<String>,
    pub background: bool,
}

/// `origin.kind` of a user record.
#[derive(Debug, Default)]
pub(super) struct Origin {
    pub kind: Option<String>,
}

/// A short string value; any other JSON type reads as absent.
#[derive(Debug, Default)]
pub(super) struct Word(pub Option<String>);

impl Word {
    pub fn is(&self, wanted: &str) -> bool {
        self.0.as_deref() == Some(wanted)
    }

    pub fn starts_with(&self, prefix: &str) -> bool {
        self.0
            .as_deref()
            .is_some_and(|text| text.starts_with(prefix))
    }
}

/// A name already reduced by `plain_name`.
#[derive(Debug, Default)]
pub(super) struct Name(pub String);

/// A number; any other JSON type reads as not finite, which `value` treats as absent.
#[derive(Debug, Default)]
pub(super) struct Number(pub f64);

/// The largest count or duration a file may hand the reader: 2^53, the last integer an `f64`
/// holds exactly.
pub(super) const MAX_NUMBER: f64 = 9_007_199_254_740_992.0;

/// `number` as a whole count: its fraction is dropped, and one below zero is 0.
#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "a session line, or a ledger's sum of shares, may hold a fraction; a count shows none"
)]
pub(super) const fn whole(number: f64) -> u64 {
    number as u64
}

impl Number {
    /// The number clamped to `[0, 2^53]`, so no file can overflow a sum; `None` when not finite.
    pub fn value(number: Option<&Self>) -> Option<f64> {
        number
            .as_ref()
            .map(|n| n.0)
            .filter(|n| n.is_finite())
            .map(|n| n.clamp(0.0, MAX_NUMBER))
    }
}

/// `true` or `"true"`.
#[derive(Debug, Default)]
pub(super) struct Flag(pub bool);

struct WordVisitor;

impl<'de> Visitor<'de> for WordVisitor {
    type Value = Word;

    fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
        formatter.write_str("any value")
    }

    fn visit_str<E: serde::de::Error>(self, text: &str) -> Result<Word, E> {
        Ok(Word(Some(text.to_owned())))
    }

    fn visit_bool<E: serde::de::Error>(self, _: bool) -> Result<Word, E> {
        Ok(Word(None))
    }

    fn visit_i64<E: serde::de::Error>(self, _: i64) -> Result<Word, E> {
        Ok(Word(None))
    }

    fn visit_u64<E: serde::de::Error>(self, _: u64) -> Result<Word, E> {
        Ok(Word(None))
    }

    fn visit_f64<E: serde::de::Error>(self, _: f64) -> Result<Word, E> {
        Ok(Word(None))
    }

    fn visit_unit<E: serde::de::Error>(self) -> Result<Word, E> {
        Ok(Word(None))
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Word, A::Error> {
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(Word(None))
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Word, A::Error> {
        while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
        Ok(Word(None))
    }
}

impl<'de> Deserialize<'de> for Word {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        deserializer.deserialize_any(WordVisitor)
    }
}

impl<'de> Deserialize<'de> for Name {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let word = Word::deserialize(deserializer)?;
        Ok(Self(plain_name(word.0.as_deref().unwrap_or(""))))
    }
}

/// Collects a scalar's kind without its text: numbers and booleans as such, a string's first
/// character and length, and skips containers.
#[derive(Default)]
struct Scalar {
    number: Option<f64>,
    flag: Option<bool>,
    head: Option<TextHead>,
    length: u64,
    true_text: bool,
}

struct ScalarVisitor;

impl<'de> Visitor<'de> for ScalarVisitor {
    type Value = Scalar;

    fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
        formatter.write_str("any value")
    }

    fn visit_bool<E: serde::de::Error>(self, value: bool) -> Result<Scalar, E> {
        Ok(Scalar {
            flag: Some(value),
            ..Scalar::default()
        })
    }

    fn visit_i64<E: serde::de::Error>(self, value: i64) -> Result<Scalar, E> {
        // `Number::value` reads a number below zero as zero.
        self.visit_u64(value.max(0).cast_unsigned())
    }

    fn visit_u64<E: serde::de::Error>(self, value: u64) -> Result<Scalar, E> {
        Ok(Scalar {
            number: Some(number::nearest(value)),
            ..Scalar::default()
        })
    }

    fn visit_f64<E: serde::de::Error>(self, value: f64) -> Result<Scalar, E> {
        Ok(Scalar {
            number: Some(value),
            ..Scalar::default()
        })
    }

    fn visit_str<E: serde::de::Error>(self, text: &str) -> Result<Scalar, E> {
        Ok(Scalar {
            head: Some(TextHead {
                tagged: text.starts_with('<'),
                empty: text.is_empty(),
            }),
            length: text.chars().count() as u64,
            true_text: text == "true",
            ..Scalar::default()
        })
    }

    fn visit_unit<E: serde::de::Error>(self) -> Result<Scalar, E> {
        Ok(Scalar::default())
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Scalar, A::Error> {
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(Scalar::default())
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Scalar, A::Error> {
        while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
        Ok(Scalar::default())
    }
}

impl<'de> Deserialize<'de> for Scalar {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        deserializer.deserialize_any(ScalarVisitor)
    }
}

/// `Option<Number>` reads `None` for a non-number, so a string where a count belongs makes the
/// figure unknown instead of failing the line.
impl<'de> Deserialize<'de> for Number {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let scalar = Scalar::deserialize(deserializer)?;
        Ok(Self(scalar.number.unwrap_or(f64::NAN)))
    }
}

impl<'de> Deserialize<'de> for Flag {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let scalar = Scalar::deserialize(deserializer)?;
        Ok(Self(scalar.flag.unwrap_or(scalar.true_text)))
    }
}

impl<'de> Deserialize<'de> for TextHead {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let scalar = Scalar::deserialize(deserializer)?;
        Ok(scalar.head.unwrap_or(Self {
            tagged: false,
            empty: true,
        }))
    }
}

/// A block inside a tool result's content: only `text` is measured.
#[derive(Default, Deserialize)]
#[serde(default)]
struct ResultPart {
    text: Option<Measured>,
}

struct Measured(u64);

impl<'de> Deserialize<'de> for Measured {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        Ok(Self(Scalar::deserialize(deserializer)?.length))
    }
}

struct LengthVisitor;

impl<'de> Visitor<'de> for LengthVisitor {
    type Value = TextLength;

    fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
        formatter.write_str("a tool result")
    }

    fn visit_str<E: serde::de::Error>(self, text: &str) -> Result<TextLength, E> {
        Ok(TextLength(text.chars().count() as u64))
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<TextLength, A::Error> {
        let mut length = 0;
        while let Some(part) = seq.next_element::<Lenient<ResultPart>>()? {
            length += part.0.and_then(|part| part.text).map_or(0, |text| text.0);
        }
        Ok(TextLength(length))
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<TextLength, A::Error> {
        while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
        Ok(TextLength(0))
    }

    fn visit_unit<E: serde::de::Error>(self) -> Result<TextLength, E> {
        Ok(TextLength(0))
    }

    fn visit_bool<E: serde::de::Error>(self, _: bool) -> Result<TextLength, E> {
        Ok(TextLength(0))
    }

    fn visit_i64<E: serde::de::Error>(self, _: i64) -> Result<TextLength, E> {
        Ok(TextLength(0))
    }

    fn visit_u64<E: serde::de::Error>(self, _: u64) -> Result<TextLength, E> {
        Ok(TextLength(0))
    }

    fn visit_f64<E: serde::de::Error>(self, _: f64) -> Result<TextLength, E> {
        Ok(TextLength(0))
    }
}

impl<'de> Deserialize<'de> for TextLength {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        deserializer.deserialize_any(LengthVisitor)
    }
}

/// A map read for its listed keys only, anything else as absent; the base of the lenient types.
struct Lenient<T>(Option<T>);

impl<'de, T: Deserialize<'de>> Deserialize<'de> for Lenient<T> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        deserializer.deserialize_any(LenientVisitor(std::marker::PhantomData))
    }
}

struct LenientVisitor<T>(std::marker::PhantomData<T>);

impl<'de, T: Deserialize<'de>> Visitor<'de> for LenientVisitor<T> {
    type Value = Lenient<T>;

    fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
        formatter.write_str("an object")
    }

    fn visit_map<A: MapAccess<'de>>(self, map: A) -> Result<Lenient<T>, A::Error> {
        let value = T::deserialize(serde::de::value::MapAccessDeserializer::new(map))?;
        Ok(Lenient(Some(value)))
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Lenient<T>, A::Error> {
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(Lenient(None))
    }

    fn visit_str<E: serde::de::Error>(self, _: &str) -> Result<Lenient<T>, E> {
        Ok(Lenient(None))
    }

    fn visit_unit<E: serde::de::Error>(self) -> Result<Lenient<T>, E> {
        Ok(Lenient(None))
    }

    fn visit_bool<E: serde::de::Error>(self, _: bool) -> Result<Lenient<T>, E> {
        Ok(Lenient(None))
    }

    fn visit_i64<E: serde::de::Error>(self, _: i64) -> Result<Lenient<T>, E> {
        Ok(Lenient(None))
    }

    fn visit_u64<E: serde::de::Error>(self, _: u64) -> Result<Lenient<T>, E> {
        Ok(Lenient(None))
    }

    fn visit_f64<E: serde::de::Error>(self, _: f64) -> Result<Lenient<T>, E> {
        Ok(Lenient(None))
    }
}

struct ContentVisitor;

impl<'de> Visitor<'de> for ContentVisitor {
    type Value = Content;

    fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
        formatter.write_str("message content")
    }

    fn visit_str<E: serde::de::Error>(self, text: &str) -> Result<Content, E> {
        Ok(Content::Text(TextHead {
            tagged: text.starts_with('<'),
            empty: text.is_empty(),
        }))
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Content, A::Error> {
        let mut blocks = Vec::new();
        while let Some(block) = seq.next_element::<Lenient<Block>>()? {
            if let Some(block) = block.0 {
                blocks.push(block);
            }
        }
        Ok(Content::Blocks(blocks))
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Content, A::Error> {
        while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
        Ok(Content::Other)
    }

    fn visit_unit<E: serde::de::Error>(self) -> Result<Content, E> {
        Ok(Content::Other)
    }

    fn visit_bool<E: serde::de::Error>(self, _: bool) -> Result<Content, E> {
        Ok(Content::Other)
    }

    fn visit_i64<E: serde::de::Error>(self, _: i64) -> Result<Content, E> {
        Ok(Content::Other)
    }

    fn visit_u64<E: serde::de::Error>(self, _: u64) -> Result<Content, E> {
        Ok(Content::Other)
    }

    fn visit_f64<E: serde::de::Error>(self, _: f64) -> Result<Content, E> {
        Ok(Content::Other)
    }
}

impl<'de> Deserialize<'de> for Content {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        deserializer.deserialize_any(ContentVisitor)
    }
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct InputKeys {
    command: Option<Word>,
    run_in_background: Option<Flag>,
}

impl<'de> Deserialize<'de> for Input {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let keys = Lenient::<InputKeys>::deserialize(deserializer)?
            .0
            .unwrap_or_default();
        Ok(Self {
            command: keys.command.and_then(|word| word.0),
            background: keys.run_in_background.is_some_and(|flag| flag.0),
        })
    }
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct OriginKeys {
    kind: Option<Word>,
}

impl<'de> Deserialize<'de> for Origin {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let keys = Lenient::<OriginKeys>::deserialize(deserializer)?
            .0
            .unwrap_or_default();
        Ok(Self {
            kind: keys.kind.and_then(|word| word.0),
        })
    }
}

/// A subagent's `.meta.json`: only its type is read.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub(super) struct SubagentMeta {
    #[serde(rename = "agentType")]
    pub agent_type: Option<Name>,
}

/// A field that is an object in the records the reader wants and may be anything in others.
fn lenient<'de, D: Deserializer<'de>, T: Deserialize<'de>>(
    deserializer: D,
) -> Result<Option<T>, D::Error> {
    Ok(Lenient::<T>::deserialize(deserializer)?.0)
}
