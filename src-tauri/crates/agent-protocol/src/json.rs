//! JSON kept as the text it came in, and the one line around a message.

use std::fmt;

use atlas_contract::{Definite, PageType, WireOutput};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Number;
use serde_json::value::RawValue;

use super::lenient;

/// A JSON value as the text it was sent as, read only when something wants it. Two are equal when
/// their texts are.
#[derive(Clone, Serialize, Deserialize, PageType)]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs", type = "unknown")]
pub struct Json(Box<RawValue>);

impl WireOutput for Json {}
/// Of an agent's own making, so `null` in it is the agent's word and not Atlas's.
impl Definite for Json {}

impl Json {
    pub(super) fn of(text: &RawValue) -> Self {
        Self(text.to_owned())
    }

    /// `None` when `value` does not write as JSON.
    pub fn written(value: &impl Serialize) -> Option<Self> {
        serde_json::value::to_raw_value(value).ok().map(Self)
    }

    pub fn text(&self) -> &str {
        self.0.get()
    }

    /// The whole value. It fails 128 levels deep, which says nothing against or for what it holds.
    pub fn parse<T: DeserializeOwned>(&self) -> Result<T, serde_json::Error> {
        serde_json::from_str(self.text())
    }

    pub fn is_object(&self) -> bool {
        self.text().starts_with('{')
    }

    /// `None` when this is no object or has no such member.
    pub fn member(&self, name: &str) -> Option<Self> {
        let members = lenient::members(self.text()).ok()?;
        members.get(name).map(|text| Self::of(text))
    }

    /// An agent's object, its members read leniently.
    pub fn read_object<T: DeserializeOwned>(&self) -> Option<T> {
        lenient::read_object(&self.0)
    }
}

impl PartialEq for Json {
    fn eq(&self, other: &Self) -> bool {
        self.text() == other.text()
    }
}

impl Eq for Json {}

/// Its size and not its text: a tool's input and answer hold whole files, and `_meta` whatever a
/// program puts there.
impl fmt::Debug for Json {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "Json({} bytes)", self.text().len())
    }
}

/// What a program says beside the protocol: a `_meta`, or a value inside it. It is read one member at
/// a time and has no `parse`, which a number or a depth beside the member that decides would fail; a
/// project's server would then pass for one that says nothing of itself.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(any(test, feature = "test-hooks"), derive(Serialize))]
#[serde(transparent)]
pub struct Meta(Json);

impl Meta {
    /// `None` when this is no object or has no such member.
    pub fn member(&self, name: &str) -> Option<Self> {
        self.0.member(name).map(Self)
    }

    /// The values of a list; none when it is no list.
    pub fn rows(&self) -> Vec<Self> {
        let rows: Vec<&RawValue> = serde_json::from_str(self.0.text()).unwrap_or_default();
        rows.into_iter().map(|text| Self(Json::of(text))).collect()
    }

    /// A text that says something, without the space around it. A byte order mark is space, as it is to
    /// the page.
    pub fn word(&self) -> Option<String> {
        let text: String = self.0.parse().ok()?;
        let word = text.trim_matches(|letter: char| letter.is_whitespace() || letter == '\u{feff}');
        (!word.is_empty()).then(|| word.to_string())
    }

    pub fn number(&self) -> Option<Number> {
        self.0.parse().ok()
    }

    pub fn is_true(&self) -> bool {
        self.0.text() == "true"
    }

    pub fn is_null(&self) -> bool {
        self.0.text() == "null"
    }
}

/// One message as it is written, its members in the order JSON-RPC names them.
#[derive(Serialize)]
pub(super) struct Envelope<'a, I, B> {
    jsonrpc: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    id: Option<&'a I>,
    #[serde(skip_serializing_if = "Option::is_none")]
    method: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    params: Option<&'a B>,
    #[serde(skip_serializing_if = "Option::is_none")]
    result: Option<&'a B>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<&'a B>,
}

impl<'a, I: Serialize, B: Serialize> Envelope<'a, I, B> {
    const EMPTY: Self = Self {
        jsonrpc: "2.0",
        id: None,
        method: None,
        params: None,
        result: None,
        error: None,
    };

    pub(super) const fn request(id: &'a I, method: &'a str, params: &'a B) -> Self {
        Self {
            id: Some(id),
            method: Some(method),
            params: Some(params),
            ..Self::EMPTY
        }
    }

    pub(super) const fn result(id: &'a I, result: &'a B) -> Self {
        Self {
            id: Some(id),
            result: Some(result),
            ..Self::EMPTY
        }
    }

    pub(super) const fn error(id: &'a I, error: &'a B) -> Self {
        Self {
            id: Some(id),
            error: Some(error),
            ..Self::EMPTY
        }
    }

    pub(super) fn line(&self) -> Result<String, serde_json::Error> {
        serde_json::to_string(self)
    }
}

impl<'a, B: Serialize> Envelope<'a, (), B> {
    pub(super) const fn notification(method: &'a str, params: &'a B) -> Self {
        Self {
            method: Some(method),
            params: Some(params),
            ..Self::EMPTY
        }
    }
}
