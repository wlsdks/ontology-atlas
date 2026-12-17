//! The answers recorded from the TypeScript before it was deleted, by `scripts/document-search/`
//! (last present at commit 7ae71ccb1c).

use std::io::Read;

use serde_json::Value;

/// A gzipped JSON file of `tests/recorded/`, parsed; the files are compiled in with
/// `include_bytes!`, since this crate reads no file.
pub fn recorded(gzipped: &[u8]) -> Value {
    let mut text = String::new();
    flate2::read::GzDecoder::new(gzipped)
        .read_to_string(&mut text)
        .unwrap();
    serde_json::from_str(&text).unwrap()
}

/// Every call the unit tests made of `file`'s `name`.
pub fn test_calls<'a>(
    calls: &'a Value,
    file: &'a str,
    name: &'a str,
) -> impl Iterator<Item = &'a Value> {
    calls
        .as_array()
        .unwrap()
        .iter()
        .filter(move |call| call["file"] == file && call["name"] == name)
}

pub fn text(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

pub fn texts(value: &Value) -> Vec<String> {
    value
        .as_array()
        .map(|items| items.iter().map(|item| text(item).to_string()).collect())
        .unwrap_or_default()
}

pub fn number(value: &Value) -> usize {
    usize::try_from(value.as_u64().unwrap()).unwrap()
}
