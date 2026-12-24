//! JSON kept as the text it came in, and the one line around a message.

use std::fmt;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;

use super::lenient;

/// A JSON value as the text it was sent as, read only when something wants it. Two are equal when
/// their texts are.
#[derive(Clone, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Json(Box<RawValue>);

impl Json {
    pub(super) fn of(text: &RawValue) -> Self {
        Self(text.to_owned())
    }

    pub fn text(&self) -> &str {
        self.0.get()
    }

    /// The whole value. It fails 128 levels deep, which says nothing against or for what it holds.
    pub fn parse<T: DeserializeOwned>(&self) -> Result<T, serde_json::Error> {
        serde_json::from_str(self.text())
    }

    /// An agent's object, its members read leniently.
    pub(super) fn read_object<T: DeserializeOwned>(&self) -> Option<T> {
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
