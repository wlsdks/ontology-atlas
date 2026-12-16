//! How long the text of one call may be. A title, a body or a `why` over its cap is refused as
//! `too_large` with its measured size, the cap and what to do instead, and nothing is written. A
//! file a person made longer still reads and takes key patches, and its body may be edited as long
//! as the edit does not make it longer.

use vault_edit::Setting;

use super::vault_view::VaultView;
use crate::error::{ErrorCode, ToolError};

/// The caps the schemas of `surface/tools.json` state: characters as JSON Schema counts them, and
/// bytes for a body, because bytes follow tokens across scripts and characters do not.
const TITLE_MAX_CHARS: usize = 200;
const WHY_MAX_CHARS: usize = 300;
const BODY_MAX_BYTES: usize = 24_576;

/// What a refusal leaves unwritten: the whole call, or one row of a batch whose other rows may have
/// been written.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refused {
    Call,
    Row,
}

impl Refused {
    fn says(self) -> &'static str {
        match self {
            Self::Call => "Nothing was written.",
            Self::Row => "This row was not written.",
        }
    }
}

fn too_large(message: String) -> ToolError {
    ToolError::new(ErrorCode::TooLarge, message)
}

/// The characters of `text` when there are more than `max`.
fn chars_over(text: Option<&Setting>, max: usize) -> Option<usize> {
    let count = text?.as_text()?.chars().count();
    (count > max).then_some(count)
}

/// `1234567` as `1,234,567`.
pub fn grouped(number: usize) -> String {
    let digits = number.to_string();
    let mut text = String::with_capacity(digits.len() + digits.len() / 3);
    for (index, digit) in digits.chars().enumerate() {
        if index > 0 && (digits.len() - index).is_multiple_of(3) {
            text.push(',');
        }
        text.push(digit);
    }
    text
}

/// Refuses a title over the cap; `name` is the argument as the call wrote it, here and below.
pub fn require_title_fits(
    title: Option<&Setting>,
    name: &str,
    refused: Refused,
) -> Result<(), ToolError> {
    match chars_over(title, TITLE_MAX_CHARS) {
        None => Ok(()),
        Some(count) => Err(too_large(format!(
            "{name} is {} characters; a title holds at most {TITLE_MAX_CHARS}. {} Put the longer wording in the body.",
            grouped(count),
            refused.says()
        ))),
    }
}

pub fn require_why_fits(
    why: Option<&Setting>,
    name: &str,
    refused: Refused,
) -> Result<(), ToolError> {
    match chars_over(why, WHY_MAX_CHARS) {
        None => Ok(()),
        Some(count) => Err(too_large(format!(
            "{name} is {} characters; a why holds at most {WHY_MAX_CHARS}. {} Keep the reason to one or two sentences.",
            grouped(count),
            refused.says()
        ))),
    }
}

/// The bytes a body takes in a file: the blank lines a write drops from its start do not count.
fn body_bytes(body: &str) -> usize {
    body.trim_start_matches('\n').len()
}

/// Refuses a body over the cap that is also longer than `held`, the body it replaces (empty for a
/// new node).
pub fn require_body_fits(
    body: &str,
    held: &str,
    name: &str,
    refused: Refused,
) -> Result<(), ToolError> {
    let bytes = body_bytes(body);
    if bytes <= BODY_MAX_BYTES || bytes <= body_bytes(held) {
        return Ok(());
    }
    Err(too_large(format!(
        "{name} is {} bytes; a node body holds at most {} bytes (UTF-8), or no more than it holds now. {} Move detail into linked nodes with add_concepts and keep this body to what defines the node.",
        grouped(bytes),
        grouped(BODY_MAX_BYTES),
        refused.says()
    )))
}

/// [`require_body_fits`] for the body of a node already in the vault. A slug that names none is
/// left for the write itself to answer.
pub fn require_replacement_fits(
    view: &VaultView<'_>,
    slug: &str,
    body: Option<&str>,
    name: &str,
) -> Result<(), ToolError> {
    let Some(body) = body.filter(|body| body_bytes(body) > BODY_MAX_BYTES) else {
        return Ok(());
    };
    let Some(document) = view.disk_slug(slug).and_then(|slug| view.document(&slug)) else {
        return Ok(());
    };
    let held = document
        .body()
        .map_err(|error| ToolError::failed(error.to_string()))?;
    require_body_fits(body, &held, name, Refused::Call)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_count_is_written_with_its_thousands_apart() {
        for (number, text) in [
            (0, "0"),
            (999, "999"),
            (24_577, "24,577"),
            (1_000_000, "1,000,000"),
        ] {
            assert_eq!(grouped(number), text);
        }
    }
}
