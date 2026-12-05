//! The small values a field holds once it is read: a block's id, the kind of folder, a path inside
//! the folder, an `https` address, a name a person typed, and text with picks of earlier results.

use serde::{Deserialize, Serialize};

/// A block's id: a short word of lowercase letters, digits and inner hyphens, starting with a
/// letter (`extract`, `ask-first`). It names the block in lines, in picks and in the heading of
/// an AI step's instruction, so it holds no `.`, space or brace.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
#[serde(transparent)]
pub struct BlockId(String);

impl BlockId {
    pub const MAX_LENGTH: usize = 32;

    pub fn parse(text: &str) -> Option<Self> {
        is_word(text, Self::MAX_LENGTH).then(|| Self(text.to_string()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl std::fmt::Display for BlockId {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(&self.0)
    }
}

/// A lowercase word with inner hyphens, starting with a letter, at most `max` bytes.
pub(crate) fn is_word(text: &str, max: usize) -> bool {
    let mut characters = text.chars();
    let starts_with_letter = characters
        .next()
        .is_some_and(|first| first.is_ascii_lowercase());
    starts_with_letter
        && text.len() <= max
        && !text.ends_with('-')
        && !text.contains("--")
        && text.chars().all(|character| {
            character.is_ascii_lowercase() || character.is_ascii_digit() || character == '-'
        })
}

/// The kind of folder an automation is judged for: the choices of a block differ between them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FolderKind {
    Organization,
    Codebase,
}

/// Which kinds of folder offer a choice.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum OfferedIn {
    Both,
    Organization,
    Codebase,
}

impl OfferedIn {
    pub(crate) fn offers(self, kind: FolderKind) -> bool {
        matches!(
            (self, kind),
            (Self::Both, _)
                | (Self::Organization, FolderKind::Organization)
                | (Self::Codebase, FolderKind::Codebase)
        )
    }
}

/// A path inside the opened folder, `/`-separated: no leading `/`, no `..` or `.`, no empty, hidden
/// or backslashed part. It is only a name here; a run resolves it through the confined access.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(transparent)]
pub struct FolderPath(String);

impl FolderPath {
    pub fn parse(text: &str) -> Option<Self> {
        let trimmed = text.strip_suffix('/').unwrap_or(text);
        let plain = !trimmed.is_empty()
            && trimmed.split('/').all(|part| {
                !part.is_empty()
                    && !part.starts_with('.')
                    && part.trim() == part
                    && !part.contains(['\\', '\0', ':'])
            });
        plain.then(|| Self(trimmed.to_string()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// An `https` address a person pasted, with a host. Nothing else is accepted as a destination
/// address: a plain `http` address would carry what is sent in the clear.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(transparent)]
pub struct HttpsAddress(String);

impl HttpsAddress {
    pub fn parse(text: &str) -> Option<Self> {
        let rest = text.strip_prefix("https://")?;
        let host = rest.split(['/', '?', '#']).next().unwrap_or_default();
        let clean = !host.is_empty()
            && !host.contains('@')
            && !text
                .chars()
                .any(|character| character.is_whitespace() || character.is_control());
        clean.then(|| Self(text.to_string()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// One piece of a text field: what the person typed, or a pick of an earlier block's result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum TextPart {
    Literal(String),
    Pick(BlockId),
}

/// A text field: literal text with picks of earlier blocks' results, written `${id}`.
///
/// `${` always opens a pick, which runs to the next `}` and holds a block id; nothing else in a
/// field is interpreted. There is no escape: a literal `${` cannot be typed, which no field the
/// blocks hold needs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Default)]
#[serde(transparent)]
pub struct Text(Vec<TextPart>);

/// Why a field's text is not text with picks.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct MalformedPick;

pub(crate) const PICK_OPEN: &str = "${";
pub(crate) const PICK_CLOSE: char = '}';

impl Text {
    pub(crate) fn parse(text: &str) -> Result<Self, MalformedPick> {
        let mut parts = Vec::new();
        let mut rest = text;
        while let Some(open) = rest.find(PICK_OPEN) {
            let (literal, after) = rest.split_at(open);
            if !literal.is_empty() {
                parts.push(TextPart::Literal(literal.to_string()));
            }
            let inside = after.get(PICK_OPEN.len()..).unwrap_or_default();
            let close = inside.find(PICK_CLOSE).ok_or(MalformedPick)?;
            let id = inside
                .get(..close)
                .and_then(BlockId::parse)
                .ok_or(MalformedPick)?;
            parts.push(TextPart::Pick(id));
            rest = inside
                .get(close + PICK_CLOSE.len_utf8()..)
                .unwrap_or_default();
        }
        if !rest.is_empty() {
            parts.push(TextPart::Literal(rest.to_string()));
        }
        Ok(Self(parts))
    }

    pub fn parts(&self) -> &[TextPart] {
        &self.0
    }

    pub fn picks(&self) -> impl Iterator<Item = &BlockId> {
        self.0.iter().filter_map(|part| match part {
            TextPart::Pick(id) => Some(id),
            TextPart::Literal(_) => None,
        })
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// The text as written in the file.
    pub fn written(&self) -> String {
        self.0
            .iter()
            .map(|part| match part {
                TextPart::Literal(text) => text.clone(),
                TextPart::Pick(id) => format!("{PICK_OPEN}{id}{PICK_CLOSE}"),
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_id_is_a_short_lowercase_word() {
        for good in ["extract", "ask-first", "read2"] {
            assert!(BlockId::parse(good).is_some(), "{good}");
        }
        for bad in [
            "",
            "Extract",
            "2read",
            "ask_first",
            "a.yes",
            "end-",
            "a--b",
            "a b",
            &"a".repeat(33),
        ] {
            assert!(BlockId::parse(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn a_pick_is_dollar_brace_id_and_nothing_else_is_read() {
        let text = Text::parse("Summary: ${draft} for {team} at $5").unwrap();
        assert_eq!(
            text.parts(),
            [
                TextPart::Literal("Summary: ".into()),
                TextPart::Pick(BlockId::parse("draft").unwrap()),
                TextPart::Literal(" for {team} at $5".into()),
            ]
        );
        assert_eq!(text.written(), "Summary: ${draft} for {team} at $5");
        for broken in ["${", "${draft", "${Draft}", "${}", "a ${two words} b"] {
            assert_eq!(Text::parse(broken), Err(MalformedPick), "{broken}");
        }
    }

    #[test]
    fn a_folder_path_stays_inside_the_folder() {
        assert_eq!(
            FolderPath::parse("deliverables/notes/").unwrap().as_str(),
            "deliverables/notes"
        );
        for bad in [
            "", "/etc", "../up", "a/../b", "a//b", ".git/x", "a\\b", "C:/x", "./a",
        ] {
            assert!(FolderPath::parse(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn an_address_is_https_with_a_host() {
        assert!(HttpsAddress::parse("https://hooks.example.com/in/abc").is_some());
        for bad in [
            "http://example.com",
            "https://",
            "https:///x",
            "https://user@example.com",
            "https://a b",
        ] {
            assert!(HttpsAddress::parse(bad).is_none(), "{bad}");
        }
    }
}
