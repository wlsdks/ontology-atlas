//! A JSON object or list with the white space its writer left, so that a change of one item gives
//! every other byte back as it was.

use std::borrow::Cow;
use std::fmt;

use serde::de::{Deserializer, MapAccess, Visitor};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use serde_json::value::RawValue;

/// What JSON allows between its words.
pub(crate) const WHITE_SPACE: [char; 4] = [' ', '\t', '\n', '\r'];

/// One object or list. What its items hold is not looked at.
pub(crate) struct Layout<'t> {
    brackets: [char; 2],
    items: Vec<Item<'t>>,
    /// The white space of one without items.
    hollow: Cow<'t, str>,
    own_line: Cow<'t, str>,
}

struct Item<'t> {
    /// The white space before it.
    lead: Cow<'t, str>,
    /// The key as it is spelled, and the colon with the space around it. None in a list.
    label: Cow<'t, str>,
    value: Cow<'t, str>,
    /// The white space after it.
    trail: Cow<'t, str>,
}

impl<'t> Layout<'t> {
    /// `text` when it is an object and nothing else. `own_line` is what its last line begins with,
    /// the line break first, and empty when it stands on one line with what is around it.
    pub(crate) fn object(text: &'t str, own_line: &str) -> Option<Self> {
        let members: Members<'t> = serde_json::from_str(text).ok()?;
        let found = members.0.into_iter();
        Self::walk(text, own_line, found.map(|(k, v)| (Some(k.get()), v.get())))
    }

    /// As [`Self::object`], of a list.
    pub(crate) fn list(text: &'t str, own_line: &str) -> Option<Self> {
        let values: Vec<&RawValue> = serde_json::from_str(text).ok()?;
        let found = values.into_iter();
        Self::walk(text, own_line, found.map(|value| (None, value.get())))
    }

    /// Finds the white space around the items a parser found, in their order.
    fn walk(
        text: &'t str,
        own_line: &str,
        found: impl Iterator<Item = (Option<&'t str>, &'t str)>,
    ) -> Option<Self> {
        let mut inside = text.chars();
        let brackets = [inside.next()?, inside.next_back()?];
        let mut rest = inside.as_str();
        let mut items: Vec<Item<'t>> = Vec::new();
        for (key, value) in found {
            if !items.is_empty() {
                rest = rest.strip_prefix(',')?;
            }
            let lead = white_space(&mut rest);
            let labelled = rest;
            if let Some(key) = key {
                rest = rest.strip_prefix(key)?;
                white_space(&mut rest);
                rest = rest.strip_prefix(':')?;
                white_space(&mut rest);
            }
            let label = labelled.strip_suffix(rest)?;
            rest = rest.strip_prefix(value)?;
            items.push(Item {
                lead: lead.into(),
                label: label.into(),
                value: value.into(),
                trail: white_space(&mut rest).into(),
            });
        }
        let hollow = white_space(&mut rest).into();
        rest.is_empty().then(|| Self {
            brackets,
            items,
            hollow,
            own_line: own_line.to_owned().into(),
        })
    }

    pub(crate) fn values(&self) -> impl Iterator<Item = &str> {
        self.items.iter().map(|item| &*item.value)
    }

    /// The value of a key, the last one of a key that stands twice, as JSON readers have it.
    pub(crate) fn get(&self, key: &str) -> Option<&str> {
        let mut named = self.items.iter().rev().filter(|item| item.is_named(key));
        named.next().map(|item| &*item.value)
    }

    /// The text of a key, and none when something else stands there.
    pub(crate) fn text(&self, key: &str) -> Option<String> {
        self.get(key).and_then(text_of)
    }

    /// What the line of an item begins with: as the last one's, or one step in from this one's own.
    pub(crate) fn item_line(&self) -> Cow<'_, str> {
        match self.items.last() {
            Some(last) => last_line(&last.lead).into(),
            None if self.own_line.is_empty() => "".into(),
            None => {
                let step = if self.own_line.ends_with('\t') {
                    "\t"
                } else {
                    "  "
                };
                format!("{}{step}", self.own_line).into()
            }
        }
    }

    /// `value` as an item here is written: over lines as the page does, or on the one line there is.
    pub(crate) fn write(&self, value: &impl Serialize) -> String {
        let line = self.item_line();
        let written = if line.is_empty() {
            serde_json::to_string(value)
        } else {
            serde_json::to_string_pretty(value).map(|text| text.replace('\n', &line))
        };
        written.unwrap_or_default()
    }

    /// Changes the value of a key, or adds the key after the others.
    pub(crate) fn set(&mut self, key: &str, value: String) {
        if let Some(item) = self.items.iter_mut().rfind(|item| item.is_named(key)) {
            item.value = value.into();
            return;
        }
        let is_tight = self
            .items
            .last()
            .is_some_and(|last| last.label.ends_with(':'));
        let colon = if is_tight { ":" } else { ": " };
        self.add(format!("{}{colon}", Value::from(key)), value);
    }

    pub(crate) fn unset(&mut self, key: &str) {
        self.keep(|item| !item.is_named(key));
    }

    /// Puts `values` where the items stand that are `ours`, in their order. Places too many go, and
    /// values too many come after the last item. What is not ours stays.
    pub(crate) fn fill(&mut self, ours: &[bool], values: Vec<String>) {
        let mut ours = ours.iter();
        let mut values = values.into_iter();
        self.keep(|item| {
            if ours.next() != Some(&true) {
                return true;
            }
            let value = values.next();
            let is_kept = value.is_some();
            item.value = value.unwrap_or_default().into();
            is_kept
        });
        for value in values {
            self.add(String::new(), value);
        }
    }

    fn add(&mut self, label: String, value: String) {
        let lead = self.item_line().into_owned().into();
        let trail = match self.items.last_mut() {
            Some(last) => std::mem::take(&mut last.trail),
            None => self.own_line.clone(),
        };
        self.items.push(Item {
            lead,
            label: label.into(),
            value: value.into(),
            trail,
        });
    }

    /// The space before the closing bracket stays when the last item goes.
    fn keep(&mut self, is_kept: impl FnMut(&mut Item<'t>) -> bool) {
        let Some(last) = self.items.last_mut() else {
            return;
        };
        let end = std::mem::take(&mut last.trail);
        self.items.retain_mut(is_kept);
        match self.items.last_mut() {
            Some(last) => last.trail = end,
            None => self.hollow = Cow::Borrowed(""),
        }
    }
}

impl fmt::Display for Layout<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let [open, close] = self.brackets;
        write!(f, "{open}")?;
        for (at, item) in self.items.iter().enumerate() {
            let comma = if at == 0 { "" } else { "," };
            let Item {
                lead,
                label,
                value,
                trail,
            } = item;
            write!(f, "{comma}{lead}{label}{value}{trail}")?;
        }
        if self.items.is_empty() {
            f.write_str(&self.hollow)?;
        }
        write!(f, "{close}")
    }
}

impl Item<'_> {
    fn is_named(&self, key: &str) -> bool {
        let spelled = self.label.trim_end_matches(WHITE_SPACE);
        spelled.strip_suffix(':').and_then(text_of).as_deref() == Some(key)
    }
}

/// The members of an object in their order, a key that stands twice too.
struct Members<'t>(Vec<(&'t RawValue, &'t RawValue)>);

impl<'t> Deserialize<'t> for Members<'t> {
    fn deserialize<D: Deserializer<'t>>(deserializer: D) -> Result<Self, D::Error> {
        struct InOrder;
        impl<'t> Visitor<'t> for InOrder {
            type Value = Members<'t>;

            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("an object")
            }

            fn visit_map<A: MapAccess<'t>>(self, mut map: A) -> Result<Members<'t>, A::Error> {
                let mut members = Vec::new();
                while let Some(member) = map.next_entry()? {
                    members.push(member);
                }
                Ok(Members(members))
            }
        }
        deserializer.deserialize_map(InOrder)
    }
}

/// The text a JSON value is; `None` for any other value.
pub(crate) fn text_of(value: &str) -> Option<String> {
    serde_json::from_slice(&whole_characters::in_json(value.as_bytes())).ok()
}

/// The last line break of a white space and what follows it; empty when it holds none.
fn last_line(space: &str) -> &str {
    let Some(at) = space.rfind('\n') else {
        return "";
    };
    let (before, line) = space.split_at(at);
    before
        .strip_suffix('\r')
        .and_then(|before| space.strip_prefix(before))
        .unwrap_or(line)
}

/// Takes the white space `rest` begins with.
fn white_space<'t>(rest: &mut &'t str) -> &'t str {
    let after = rest.trim_start_matches(WHITE_SPACE);
    let space = rest.strip_suffix(after).unwrap_or_default();
    *rest = after;
    space
}

#[cfg(test)]
#[path = "json_layout_tests.rs"]
mod tests;
