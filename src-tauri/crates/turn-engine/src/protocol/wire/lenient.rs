//! Reads of an agent's JSON that lose a member and never the line: a member of another shape reads
//! as absent, as it does in the page.

use std::borrow::Cow;
use std::collections::HashMap;

use serde::{Deserialize, Deserializer};
use serde_json::value::RawValue;

const REPLACEMENT: &str = "\\ufffd";
/// `\uXXXX`.
const ESCAPE_BYTES: usize = 6;

pub(super) fn value<'de, D, T>(from: D) -> Result<Option<T>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    let text = <&RawValue>::deserialize(from)?;
    Ok(serde_json::from_str(text.get()).ok())
}

/// `value` for a struct, which `serde` would also fill from an array by position.
pub(super) fn object<'de, D, T>(from: D) -> Result<Option<T>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    Ok(read_object(<&RawValue>::deserialize(from)?))
}

/// The objects of a list that read; `None` when it is no list.
pub(super) fn objects<'de, D, T>(from: D) -> Result<Option<Vec<T>>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    let text = <&RawValue>::deserialize(from)?;
    let rows: Option<Vec<&RawValue>> = serde_json::from_str(text.get()).ok();
    Ok(rows.map(|rows| rows.into_iter().filter_map(read_object).collect()))
}

pub(super) fn read_object<'de, T: Deserialize<'de>>(text: &'de RawValue) -> Option<T> {
    let is_object = text.get().starts_with('{');
    is_object
        .then(|| serde_json::from_str(text.get()).ok())
        .flatten()
}

/// The member that says which kind of object this is. `serde` would find it too, and read the rest
/// from a copy that cannot hold a `Json`.
pub(super) fn tag(text: &RawValue, name: &str) -> Option<String> {
    let members: HashMap<String, &RawValue> = serde_json::from_str(text.get()).ok()?;
    serde_json::from_str(members.get(name)?.get()).ok()
}

/// `line` with each half of a UTF-16 pair that stands alone replaced. JavaScript writes one when a
/// text is cut inside an emoji, and `serde_json` refuses the text that holds it.
pub(super) fn whole_characters(line: &str) -> Cow<'_, str> {
    if !line.contains("\\ud") && !line.contains("\\uD") {
        return Cow::Borrowed(line);
    }
    let mut mended = String::new();
    let mut copied = 0;
    let mut at = 0;
    while let Some(found) = line.get(at..).and_then(|rest| rest.find('\\')) {
        let escape = at + found;
        at = match (
            surrogate(line, escape),
            surrogate(line, escape + ESCAPE_BYTES),
        ) {
            (Some(Surrogate::High), Some(Surrogate::Low)) => escape + 2 * ESCAPE_BYTES,
            (Some(_), _) => {
                mended.push_str(line.get(copied..escape).unwrap_or_default());
                mended.push_str(REPLACEMENT);
                copied = escape + ESCAPE_BYTES;
                copied
            }
            // The backslash and what it escapes, so `\\ud83d` is a backslash and four letters.
            (None, _) => escape + 2,
        };
    }
    if copied == 0 {
        return Cow::Borrowed(line);
    }
    mended.push_str(line.get(copied..).unwrap_or_default());
    Cow::Owned(mended)
}

enum Surrogate {
    High,
    Low,
}

/// The half of a pair the escape at `at` writes.
fn surrogate(line: &str, at: usize) -> Option<Surrogate> {
    let digits = line.get(at..at + ESCAPE_BYTES)?.strip_prefix("\\u")?;
    match u16::from_str_radix(digits, 16).ok()? {
        0xD800..=0xDBFF => Some(Surrogate::High),
        0xDC00..=0xDFFF => Some(Surrogate::Low),
        _ => None,
    }
}
