//! What an answer gives back of a file that a write removes or replaces whole: the text of its
//! frontmatter that no read shows, and so neither the caller nor `captured` has.

use answer_format::utf16;
use vault_document::FULL_BODY_MAX_CHARS;
use vault_edit::{SourceDocument, TakenText, unread_text};

use super::size_caps::grouped;
use crate::error::{ErrorCode, ToolError};

/// Each text on a line of its own, under the number of its line in the file.
pub fn numbered(texts: &[TakenText]) -> String {
    let lines: Vec<String> = texts
        .iter()
        .map(|TakenText { line, text }| format!("line {line}: {text}"))
        .collect();
    lines.join("\n")
}

/// The refusal of a write that takes more unread text out of `slug` than one answer gives back.
pub fn too_much_to_give_back(slug: &str, texts: &[TakenText]) -> Option<ToolError> {
    let length = utf16::len(&numbered(texts));
    (length > FULL_BODY_MAX_CHARS).then(|| {
        ToolError::new(
            ErrorCode::TooLarge,
            format!(
                "{slug}.md would lose {} characters of comments and notes in its frontmatter that a read does not show, and an answer gives back at most {}. Nothing was changed. That text is for a person to move or shorten in the file.",
                grouped(length),
                grouped(FULL_BODY_MAX_CHARS)
            ),
        )
    })
}

/// What the answer says, in a preview too, of the unread text in the frontmatter of `slug`, which
/// goes with the file; `None` when a read shows all of it.
pub fn unread_notice(slug: &str, source: &SourceDocument) -> Result<Option<String>, ToolError> {
    let texts = unread_text(&source.document);
    if let Some(refusal) = too_much_to_give_back(slug, &texts) {
        return Err(refusal);
    }
    Ok((!texts.is_empty()).then(|| {
        format!(
            "The frontmatter of {slug}.md holds the text below, which a read does not show and which goes with the file. Tell the human, or keep what still matters in another node.\n{}",
            numbered(&texts)
        )
    }))
}
