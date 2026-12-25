//! A habit note's text and its index line, built only from the app's own catalogue
//! (`rules.<key>` of `messages/<locale>/harnessImprove.json`, compiled in): the page never sends
//! text to write.

use super::super::contract::Kind;
use std::sync::OnceLock;

const CATALOGUES: [(&str, &str); 4] = [
    (
        "en",
        include_str!("../../../../../../messages/en/harnessImprove.json"),
    ),
    (
        "ko",
        include_str!("../../../../../../messages/ko/harnessImprove.json"),
    ),
    (
        "ja",
        include_str!("../../../../../../messages/ja/harnessImprove.json"),
    ),
    (
        "zh",
        include_str!("../../../../../../messages/zh/harnessImprove.json"),
    ),
];

/// One rule's catalogue entry, in one language.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NoteText {
    pub name: String,
    pub description: String,
    pub body: String,
}

fn parsed() -> &'static [(&'static str, serde_json::Value)] {
    static PARSED: OnceLock<Vec<(&'static str, serde_json::Value)>> = OnceLock::new();
    PARSED.get_or_init(|| {
        CATALOGUES
            .iter()
            .filter_map(|(locale, text)| {
                serde_json::from_str(text)
                    .ok()
                    .map(|value: serde_json::Value| (*locale, value))
            })
            .collect()
    })
}

/// `ko-KR`, `ko_KR` and `KO` read as `ko`; a language the app has no catalogue for reads `en`.
fn catalogue_locale(locale: &str) -> &'static str {
    let language = locale
        .split(['-', '_'])
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    CATALOGUES
        .iter()
        .map(|(known, _)| *known)
        .find(|known| *known == language)
        .unwrap_or("en")
}

/// One line, so a catalogue value can never add a line to the note's frontmatter or the index.
fn one_line(value: &str) -> String {
    value.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// `kind`'s rule in `locale`; `None` only when the compiled catalogue lacks it.
pub fn note_text(kind: Kind, locale: &str) -> Option<NoteText> {
    let locale = catalogue_locale(locale);
    let (_, catalogue) = parsed().iter().find(|(known, _)| *known == locale)?;
    let rule = catalogue.get("rules")?.get(kind.rule_key())?;
    let field = |name: &str| rule.get(name)?.as_str().map(one_line);
    Some(NoteText {
        name: field("name")?,
        description: field("description")?,
        body: rule.get("body")?.as_str()?.trim().to_owned(),
    })
}

/// A YAML scalar that reads back as `value`: plain when it can be, else double-quoted.
#[cfg(target_os = "macos")]
fn yaml_scalar(value: &str) -> String {
    let plain = !value.is_empty()
        && !value.contains(": ")
        && !value.contains(" #")
        && !value.ends_with(':')
        && !value.starts_with(|c: char| "-?:,[]{}#&*!|>'\"%@`".contains(c) || c.is_whitespace())
        && !value.ends_with(char::is_whitespace);
    if plain {
        return value.to_owned();
    }
    let escaped = value.replace('\\', "\\\\").replace('"', "\\\"");
    format!("\"{escaped}\"")
}

/// The note's bytes: frontmatter with `name`, `description` and `metadata.type: feedback`, a blank
/// line, the body.
#[cfg(target_os = "macos")]
pub fn note_contents(text: &NoteText) -> String {
    format!(
        "---\nname: {}\ndescription: {}\nmetadata:\n  type: feedback\n---\n\n{}\n",
        yaml_scalar(&text.name),
        yaml_scalar(&text.description),
        text.body
    )
}

/// `- [<name>](atlas-<kind>.md) — <description>`, without its line ending.
pub fn index_line(kind: Kind, text: &NoteText) -> String {
    let name = text.name.replace(['[', ']'], "");
    format!(
        "- [{name}]({}) \u{2014} {}",
        kind.note_file(),
        text.description
    )
}

/// What appending `line` to `index` adds: a line ending first when the index lacks its last one.
#[cfg(target_os = "macos")]
pub fn appended(index: &[u8], line: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(line.len() + 2);
    if !index.is_empty() && !index.ends_with(b"\n") {
        out.push(b'\n');
    }
    out.extend_from_slice(line.as_bytes());
    out.push(b'\n');
    out
}

/// Bytes a Keep of `kind` in `locale` adds to the index at every session start, for an index that
/// ends with a line ending. `None` only when the catalogue lacks the rule.
pub fn bytes_added(kind: Kind, locale: &str) -> Option<u64> {
    let text = note_text(kind, locale)?;
    Some(index_line(kind, &text).len() as u64 + 1)
}
