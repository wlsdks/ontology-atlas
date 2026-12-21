//! The arguments of a `tools/call`, kept as the JSON the agent sent.
//!
//! Each argument stays unread text until a handler asks for it as a type, so the server never builds
//! a tree of what an agent nested: a request nested a million deep costs the same to hold as a
//! shallow one. A handler reads the arguments it knows with [`Arguments::read`]. `serde_json` reads
//! nesting no deeper than 128 levels, and a deeper argument is refused there as an invalid argument
//! that names it, like any other value of the wrong shape.

use indexmap::IndexMap;
use serde::de::DeserializeOwned;
use serde::{Serialize, Serializer};
use serde_json::value::RawValue;

use crate::error::ToolError;
use crate::raw_json::{Kind, elements, string_value};

/// The members of the `arguments` object, in the order the agent sent them.
#[derive(Debug, Default)]
pub struct Arguments {
    fields: IndexMap<String, Box<RawValue>>,
    /// The arguments that held half of a surrogate pair, which the server refuses before any
    /// handler runs ([`Arguments::first_malformed`]).
    malformed: Vec<String>,
}

impl Arguments {
    pub fn from_fields(fields: IndexMap<String, Box<RawValue>>) -> Self {
        Self {
            fields,
            malformed: Vec::new(),
        }
    }

    #[must_use]
    pub fn with_malformed(mut self, names: Vec<String>) -> Self {
        self.malformed = names;
        self
    }

    /// These arguments with `key` set to the string `value`, the rest as sent.
    #[must_use]
    pub fn with_text(&self, key: &str, value: &str) -> Self {
        let mut fields = self.fields.clone();
        if let Ok(raw) = RawValue::from_string(answer_format::json::quote(value)) {
            fields.insert(key.to_string(), raw);
        }
        Self {
            fields,
            malformed: self.malformed.clone(),
        }
    }

    /// Takes `key` out of the arguments, as if it had not been sent.
    pub fn remove(&mut self, key: &str) {
        self.fields.shift_remove(key);
    }

    pub fn is_empty(&self) -> bool {
        self.fields.is_empty()
    }

    pub fn keys(&self) -> impl Iterator<Item = &str> {
        self.fields.keys().map(String::as_str)
    }

    pub fn get(&self, key: &str) -> Option<&RawValue> {
        self.fields.get(key).map(|raw| &**raw)
    }

    /// The first argument, in the order sent, that held half of a surrogate pair.
    pub fn first_malformed(&self) -> Option<&str> {
        self.keys()
            .find(|key| self.malformed.iter().any(|name| name == key))
    }

    /// The argument as text, when it is a string.
    pub fn string(&self, key: &str) -> Option<String> {
        let raw = self.get(key)?;
        (Kind::of(raw) == Kind::String)
            .then(|| string_value(raw))
            .flatten()
    }

    /// The elements of the argument when it is an array, each left as text.
    pub fn elements(&self, key: &str) -> Option<Vec<&RawValue>> {
        elements(self.get(key)?)
    }

    /// Whether the call is a preview its own words ask for, `confirm: false`, which changes
    /// nothing and so asks no one.
    pub fn asks_for_preview(&self) -> bool {
        self.get("confirm").is_some_and(|raw| raw.get() == "false")
    }

    /// One argument as `T`: `None` when it was not sent, and an invalid-argument failure naming it
    /// when it is not a `T`.
    pub fn read<T: DeserializeOwned>(&self, key: &str) -> Result<Option<T>, ToolError> {
        let Some(raw) = self.get(key) else {
            return Ok(None);
        };
        serde_json::from_str(raw.get()).map(Some).map_err(|error| {
            ToolError::invalid(format!(
                "Argument \"{key}\" is not valid: {}.",
                without_position(&error)
            ))
        })
    }
}

impl Serialize for Arguments {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        self.fields.serialize(serializer)
    }
}

/// What a `serde_json` failure says, without the line and column of the text it was reading.
fn without_position(error: &serde_json::Error) -> String {
    let text = error.to_string();
    match text.rsplit_once(" at line ") {
        Some((message, _)) => message.to_string(),
        None => text,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn arguments(text: &str) -> Arguments {
        Arguments::from_fields(serde_json::from_str(text).expect("reads"))
    }

    #[test]
    fn a_handler_reads_one_argument_as_a_type() {
        let arguments = arguments(r#"{"limit":3,"domain":"pay"}"#);
        assert_eq!(arguments.read::<u32>("limit").expect("reads"), Some(3));
        assert_eq!(arguments.read::<u32>("offset").expect("reads"), None);
        assert_eq!(
            arguments
                .read::<String>("domain")
                .expect("reads")
                .as_deref(),
            Some("pay")
        );
    }

    #[test]
    fn an_argument_of_the_wrong_type_is_refused_by_name() {
        let arguments = arguments(r#"{"limit":"3"}"#);
        let error = arguments.read::<u32>("limit").expect_err("refused");
        assert_eq!(error.code(), crate::error::ErrorCode::InvalidArguments);
        assert_eq!(
            error.message(),
            "Argument \"limit\" is not valid: invalid type: string \"3\", expected u32."
        );
    }

    #[test]
    fn an_argument_nested_past_the_depth_serde_reads_is_refused_by_name() {
        let depth = 200;
        let nested = format!("{}{}", "[".repeat(depth), "]".repeat(depth));
        let arguments = arguments(&format!(r#"{{"tree":{nested}}}"#));
        let error = arguments
            .read::<serde_json::Value>("tree")
            .expect_err("refused");
        assert_eq!(
            error.message(),
            "Argument \"tree\" is not valid: recursion limit exceeded."
        );
    }
}
