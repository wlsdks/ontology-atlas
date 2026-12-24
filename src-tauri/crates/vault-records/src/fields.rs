//! The fields of a record as whoever wrote them left them: one that is missing or of another kind
//! says nothing, and what the record cannot do without is asked for with `?`.

use atlas_contract::{Count, Millis, Moment};
use serde_json::{Map, Value};

/// A word a record is written with, for each value it may name.
pub(crate) trait Word: Copy + 'static {
    const WORDS: &'static [(&'static str, Self)];

    fn of(word: &str) -> Option<Self> {
        let known = Self::WORDS.iter().find(|(known, _)| *known == word);
        known.map(|(_, value)| *value)
    }
}

/// The field is there and does not read, which is not a field that is missing.
#[derive(Debug)]
pub(crate) struct Misread;

pub(crate) struct Fields(Map<String, Value>);

impl Fields {
    /// Those of a text that is one JSON object.
    pub(crate) fn read(text: &[u8]) -> Option<Self> {
        serde_json::from_slice(&whole_characters::in_json(text))
            .ok()
            .and_then(Self::of)
    }

    pub(crate) fn of(value: Value) -> Option<Self> {
        match value {
            Value::Object(fields) => Some(Self(fields)),
            _ => None,
        }
    }

    pub(crate) fn get(&self, name: &str) -> Option<&Value> {
        self.0.get(name)
    }

    pub(crate) fn record(&mut self, name: &str) -> Option<Self> {
        self.0.remove(name).and_then(Self::of)
    }

    /// The record of a field that may be missing.
    pub(crate) fn optional<Told>(
        &mut self,
        name: &str,
        read: impl FnOnce(Self) -> Option<Told>,
    ) -> Result<Option<Told>, Misread> {
        match self.0.remove(name) {
            None => Ok(None),
            Some(value) => Self::of(value).and_then(read).map(Some).ok_or(Misread),
        }
    }

    pub(crate) fn text(&mut self, name: &str) -> Option<String> {
        match self.0.remove(name)? {
            Value::String(text) => Some(text),
            _ => None,
        }
    }

    /// Without the white space around it, and none when nothing else is there.
    pub(crate) fn trimmed(&mut self, name: &str) -> Option<String> {
        let text = self.text(name)?;
        let trimmed = text.trim();
        (!trimmed.is_empty()).then(|| trimmed.to_string())
    }

    /// The texts of a list, without whatever else stands in it.
    pub(crate) fn texts(&mut self, name: &str) -> Vec<String> {
        self.list(name, |item| match item {
            Value::String(text) => Some(text),
            _ => None,
        })
    }

    pub(crate) fn whole_list(&mut self, name: &str) -> Option<Vec<Value>> {
        match self.0.remove(name)? {
            Value::Array(items) => Some(items),
            _ => None,
        }
    }

    pub(crate) fn is_text(&self, name: &str, text: &str) -> bool {
        self.0.get(name).and_then(Value::as_str) == Some(text)
    }

    /// The items of a list that `read` can read.
    pub(crate) fn list<Item>(
        &mut self,
        name: &str,
        read: impl FnMut(Value) -> Option<Item>,
    ) -> Vec<Item> {
        match self.0.remove(name) {
            Some(Value::Array(items)) => items.into_iter().filter_map(read).collect(),
            _ => Vec::new(),
        }
    }

    pub(crate) fn whole_number(&self, name: &str) -> Option<u64> {
        self.0.get(name)?.as_u64()
    }

    pub(crate) fn count(&self, name: &str) -> Count {
        Count::of(self.whole_number(name).unwrap_or(0))
    }

    pub(crate) fn millis(&self, name: &str) -> Millis {
        Millis::of(self.whole_number(name).unwrap_or(0))
    }

    pub(crate) fn is_true(&self, name: &str) -> bool {
        self.0.get(name) == Some(&Value::Bool(true))
    }

    pub(crate) fn moment(&self, name: &str) -> Option<Moment> {
        self.0.get(name)?.as_str().and_then(Moment::parse)
    }

    pub(crate) fn word<W: Word>(&self, name: &str) -> Option<W> {
        self.0.get(name)?.as_str().and_then(W::of)
    }
}

/// A list that says something, or none.
pub(crate) fn unless_empty<Item>(items: Vec<Item>) -> Option<Vec<Item>> {
    (!items.is_empty()).then_some(items)
}
