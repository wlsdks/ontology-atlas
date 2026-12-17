//! JSON as JavaScript holds it, for the meaning-transition record.
//!
//! A record's Markdown writes each field with `JSON.stringify`, so its bytes follow the order the
//! object's keys were added in, and its digests follow the keys sorted by
//! `localeCompare(…, 'en')`. `serde_json`'s map sorts by bytes and drops the first order, and its
//! number reader may land one unit away from the double `JSON.parse` gives; this reader keeps
//! both. An object lists its keys as a JavaScript object does: array indices first, ascending,
//! then every other key in the order it was added.
//!
//! One difference is chosen: a string holding half of a surrogate pair, which `JSON.parse` keeps
//! and Rust cannot, is refused.

use std::fmt;

use answer_format::collation::sort_text_by;
use serde::ser::{SerializeMap, SerializeSeq};
use serde::{Serialize, Serializer};

/// Nesting deeper than this is refused instead of read: no record comes near it, and the reader
/// recurses once per level.
const DEPTH_LIMIT: usize = 256;

#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Json {
    Null,
    Bool(bool),
    /// Every JSON number is a double, as in JavaScript.
    Number(f64),
    String(String),
    Array(Vec<Json>),
    Object(Object),
}

/// An object's own keys in the order JavaScript lists them.
#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct Object {
    entries: Vec<(String, Json)>,
}

/// Whether `key` is a canonical array index (`"0"`, `"12"`, below 2^32 - 1), which JavaScript lists
/// ahead of every other key.
fn array_index(key: &str) -> Option<u32> {
    let first = key.bytes().next()?;
    if !key.bytes().all(|byte| byte.is_ascii_digit()) || (first == b'0' && key.len() > 1) {
        return None;
    }
    key.parse::<u32>().ok().filter(|index| *index != u32::MAX)
}

impl Object {
    pub(crate) fn new() -> Self {
        Self::default()
    }

    pub(crate) fn get(&self, key: &str) -> Option<&Json> {
        self.entries
            .iter()
            .find(|(name, _)| name == key)
            .map(|(_, value)| value)
    }

    pub(crate) fn contains(&self, key: &str) -> bool {
        self.get(key).is_some()
    }

    pub(crate) fn len(&self) -> usize {
        self.entries.len()
    }

    pub(crate) fn iter(&self) -> impl Iterator<Item = (&str, &Json)> {
        self.entries
            .iter()
            .map(|(name, value)| (name.as_str(), value))
    }

    pub(crate) fn values(&self) -> impl Iterator<Item = &Json> {
        self.entries.iter().map(|(_, value)| value)
    }

    /// `object[key] = value`: an existing key keeps its place, a new one takes the place
    /// JavaScript gives it.
    pub(crate) fn set(&mut self, key: impl Into<String>, value: Json) {
        let key = key.into();
        if let Some(slot) = self.entries.iter_mut().find(|(name, _)| *name == key) {
            slot.1 = value;
            return;
        }
        let at = match array_index(&key) {
            Some(index) => self
                .entries
                .iter()
                .position(|(name, _)| array_index(name).is_none_or(|other| other > index))
                .unwrap_or(self.entries.len()),
            None => self.entries.len(),
        };
        self.entries.insert(at, (key, value));
    }

    /// `const { [key]: _, ...rest } = object`: the object without `key`, in the same order.
    pub(crate) fn without(&self, key: &str) -> Self {
        Self {
            entries: self
                .entries
                .iter()
                .filter(|(name, _)| name != key)
                .cloned()
                .collect(),
        }
    }
}

impl Json {
    pub(crate) fn as_object(&self) -> Option<&Object> {
        match self {
            Self::Object(object) => Some(object),
            _ => None,
        }
    }

    pub(crate) fn as_array(&self) -> Option<&[Json]> {
        match self {
            Self::Array(items) => Some(items),
            _ => None,
        }
    }

    pub(crate) fn as_str(&self) -> Option<&str> {
        match self {
            Self::String(text) => Some(text),
            _ => None,
        }
    }

    /// `value[key]` of an object; `None` is `undefined`.
    pub(crate) fn get(&self, key: &str) -> Option<&Json> {
        self.as_object().and_then(|object| object.get(key))
    }

    pub(crate) fn text(text: &str) -> Self {
        Self::String(text.to_string())
    }
}

/// `left === right`, `undefined` being `None`. Two objects or arrays are never the same value.
pub(crate) fn strict_eq(left: Option<&Json>, right: Option<&Json>) -> bool {
    match (left, right) {
        (None, None) => true,
        (Some(Json::Null), Some(Json::Null)) => true,
        (Some(Json::Bool(left)), Some(Json::Bool(right))) => left == right,
        (Some(Json::Number(left)), Some(Json::Number(right))) => left == right,
        (Some(Json::String(left)), Some(Json::String(right))) => left == right,
        _ => false,
    }
}

/// Why a text is not JSON.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct NotJson {
    at: usize,
    why: &'static str,
}

impl fmt::Display for NotJson {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{} at byte {}", self.why, self.at)
    }
}

/// `JSON.parse(text)`.
pub(crate) fn parse(text: &str) -> Result<Json, NotJson> {
    let mut reader = Reader {
        text,
        bytes: text.as_bytes(),
        at: 0,
    };
    reader.space();
    let value = reader.value(0)?;
    reader.space();
    if reader.at != reader.bytes.len() {
        return Err(reader.fail("text after the value"));
    }
    Ok(value)
}

struct Reader<'a> {
    text: &'a str,
    bytes: &'a [u8],
    at: usize,
}

impl Reader<'_> {
    fn fail(&self, why: &'static str) -> NotJson {
        NotJson { at: self.at, why }
    }

    fn peek(&self) -> Option<u8> {
        self.bytes.get(self.at).copied()
    }

    fn space(&mut self) {
        while matches!(self.peek(), Some(b' ' | b'\t' | b'\n' | b'\r')) {
            self.at += 1;
        }
    }

    fn eat(&mut self, byte: u8) -> bool {
        if self.peek() == Some(byte) {
            self.at += 1;
            true
        } else {
            false
        }
    }

    fn word(&mut self, word: &str, value: Json) -> Result<Json, NotJson> {
        if self.bytes.get(self.at..self.at + word.len()) == Some(word.as_bytes()) {
            self.at += word.len();
            Ok(value)
        } else {
            Err(self.fail("an unknown word"))
        }
    }

    fn value(&mut self, depth: usize) -> Result<Json, NotJson> {
        if depth > DEPTH_LIMIT {
            return Err(self.fail("nesting deeper than a record holds"));
        }
        match self.peek() {
            Some(b'n') => self.word("null", Json::Null),
            Some(b't') => self.word("true", Json::Bool(true)),
            Some(b'f') => self.word("false", Json::Bool(false)),
            Some(b'"') => self.string().map(Json::String),
            Some(b'[') => self.array(depth),
            Some(b'{') => self.object(depth),
            Some(b'-' | b'0'..=b'9') => self.number(),
            _ => Err(self.fail("no value")),
        }
    }

    fn array(&mut self, depth: usize) -> Result<Json, NotJson> {
        self.at += 1;
        let mut items = Vec::new();
        self.space();
        if self.eat(b']') {
            return Ok(Json::Array(items));
        }
        loop {
            self.space();
            items.push(self.value(depth + 1)?);
            self.space();
            if self.eat(b']') {
                return Ok(Json::Array(items));
            }
            if !self.eat(b',') {
                return Err(self.fail("an array without `,` or `]`"));
            }
        }
    }

    fn object(&mut self, depth: usize) -> Result<Json, NotJson> {
        self.at += 1;
        let mut object = Object::new();
        self.space();
        if self.eat(b'}') {
            return Ok(Json::Object(object));
        }
        loop {
            self.space();
            if self.peek() != Some(b'"') {
                return Err(self.fail("a key that is no string"));
            }
            let key = self.string()?;
            self.space();
            if !self.eat(b':') {
                return Err(self.fail("a key without `:`"));
            }
            self.space();
            let value = self.value(depth + 1)?;
            // A repeated key keeps its first place and its last value, as `JSON.parse` does.
            object.set(key, value);
            self.space();
            if self.eat(b'}') {
                return Ok(Json::Object(object));
            }
            if !self.eat(b',') {
                return Err(self.fail("an object without `,` or `}`"));
            }
        }
    }

    fn digits(&mut self) -> usize {
        let start = self.at;
        while matches!(self.peek(), Some(b'0'..=b'9')) {
            self.at += 1;
        }
        self.at - start
    }

    fn number(&mut self) -> Result<Json, NotJson> {
        let start = self.at;
        self.eat(b'-');
        if self.eat(b'0') {
            if matches!(self.peek(), Some(b'0'..=b'9')) {
                return Err(self.fail("a number with a leading zero"));
            }
        } else if self.digits() == 0 {
            return Err(self.fail("a number without digits"));
        }
        if self.eat(b'.') && self.digits() == 0 {
            return Err(self.fail("a fraction without digits"));
        }
        if matches!(self.peek(), Some(b'e' | b'E')) {
            self.at += 1;
            if !self.eat(b'+') {
                self.eat(b'-');
            }
            if self.digits() == 0 {
                return Err(self.fail("an exponent without digits"));
            }
        }
        // Rust rounds a decimal to the nearest double as `JSON.parse` does, and an overflow to an
        // infinity as it does.
        self.text
            .get(start..self.at)
            .and_then(|digits| digits.parse::<f64>().ok())
            .map(Json::Number)
            .ok_or_else(|| self.fail("a number Rust cannot read"))
    }

    fn hex4(&mut self) -> Result<u32, NotJson> {
        let digits = self
            .text
            .get(self.at..self.at + 4)
            .filter(|digits| digits.bytes().all(|byte| byte.is_ascii_hexdigit()))
            .ok_or_else(|| self.fail("a `\\u` escape without four hex digits"))?;
        let value = u32::from_str_radix(digits, 16).map_err(|_| self.fail("a `\\u` escape"))?;
        self.at += 4;
        Ok(value)
    }

    fn string(&mut self) -> Result<String, NotJson> {
        self.at += 1;
        let mut text = String::new();
        loop {
            let start = self.at;
            while matches!(self.peek(), Some(byte) if byte != b'"' && byte != b'\\' && byte >= 0x20)
            {
                self.at += 1;
            }
            // Only ASCII bytes stop the run, so both ends fall on character boundaries.
            text.push_str(self.text.get(start..self.at).unwrap_or_default());
            match self.peek() {
                Some(b'"') => {
                    self.at += 1;
                    return Ok(text);
                }
                Some(b'\\') => {
                    self.at += 1;
                    let escape = self
                        .peek()
                        .ok_or_else(|| self.fail("an unfinished escape"))?;
                    self.at += 1;
                    match escape {
                        b'"' => text.push('"'),
                        b'\\' => text.push('\\'),
                        b'/' => text.push('/'),
                        b'b' => text.push('\u{8}'),
                        b'f' => text.push('\u{c}'),
                        b'n' => text.push('\n'),
                        b'r' => text.push('\r'),
                        b't' => text.push('\t'),
                        b'u' => text.push(self.escaped_char()?),
                        _ => return Err(self.fail("an unknown escape")),
                    }
                }
                Some(_) => return Err(self.fail("a control character in a string")),
                None => return Err(self.fail("an unfinished string")),
            }
        }
    }

    fn escaped_char(&mut self) -> Result<char, NotJson> {
        let first = self.hex4()?;
        let code = if (0xD800..0xDC00).contains(&first) {
            if self.bytes.get(self.at..self.at + 2) != Some(b"\\u") {
                return Err(self.fail("half of a surrogate pair"));
            }
            self.at += 2;
            let second = self.hex4()?;
            if !(0xDC00..0xE000).contains(&second) {
                return Err(self.fail("half of a surrogate pair"));
            }
            0x10000 + ((first - 0xD800) << 10) + (second - 0xDC00)
        } else {
            first
        };
        char::from_u32(code).ok_or_else(|| self.fail("half of a surrogate pair"))
    }
}

/// `JSON.stringify(value)`, keys in the object's own order.
pub(crate) fn stringify(value: &Json) -> String {
    let mut text = String::new();
    write(value, &mut text);
    text
}

fn write(value: &Json, text: &mut String) {
    match value {
        Json::Null => text.push_str("null"),
        Json::Bool(true) => text.push_str("true"),
        Json::Bool(false) => text.push_str("false"),
        Json::Number(number) => text.push_str(&answer_format::number::text(*number)),
        Json::String(string) => text.push_str(&answer_format::json::quote(string)),
        Json::Array(items) => {
            text.push('[');
            for (index, item) in items.iter().enumerate() {
                if index > 0 {
                    text.push(',');
                }
                write(item, text);
            }
            text.push(']');
        }
        Json::Object(object) => {
            text.push('{');
            for (index, (key, item)) in object.iter().enumerate() {
                if index > 0 {
                    text.push(',');
                }
                text.push_str(&answer_format::json::quote(key));
                text.push(':');
                write(item, text);
            }
            text.push('}');
        }
    }
}

/// The record's `stable(value)`: every object rebuilt with its keys sorted by
/// `localeCompare(…, 'en')`. Rebuilding lists array indices first again, as
/// `Object.fromEntries` does.
pub(crate) fn stable(value: &Json) -> Json {
    match value {
        Json::Array(items) => Json::Array(items.iter().map(stable).collect()),
        Json::Object(object) => {
            let mut entries: Vec<(&str, &Json)> = object.iter().collect();
            sort_text_by(&mut entries, |(key, _)| key);
            let mut sorted = Object::new();
            for (key, item) in entries {
                sorted.set(key, stable(item));
            }
            Json::Object(sorted)
        }
        other => other.clone(),
    }
}

/// Sent to the page as JSON: the page reads the keys back in this order.
impl Serialize for Json {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Null => serializer.serialize_unit(),
            Self::Bool(value) => serializer.serialize_bool(*value),
            Self::Number(number) => {
                const SAFE: f64 = 9_007_199_254_740_991.0;
                if number.fract() == 0.0 && number.abs() <= SAFE {
                    // A whole number within 2^53 is exactly an i64.
                    serializer.serialize_i64(*number as i64)
                } else {
                    serializer.serialize_f64(*number)
                }
            }
            Self::String(text) => serializer.serialize_str(text),
            Self::Array(items) => {
                let mut sequence = serializer.serialize_seq(Some(items.len()))?;
                for item in items {
                    sequence.serialize_element(item)?;
                }
                sequence.end()
            }
            Self::Object(object) => {
                let mut map = serializer.serialize_map(Some(object.len()))?;
                for (key, item) in object.iter() {
                    map.serialize_entry(key, item)?;
                }
                map.end()
            }
        }
    }
}
