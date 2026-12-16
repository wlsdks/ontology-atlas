//! What an answer gives back of a file that a write removes or replaces whole: the text of its
//! frontmatter that no read shows, and so neither the caller nor `captured` has.

use answer_format::{utf16, whitespace};
use vault_document::FULL_BODY_MAX_CHARS;
use vault_edit::{SourceDocument, TakenText, unread_text};

use super::size_caps::grouped;
use super::write_guard::SentGuard;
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
    let length = length_given_back(texts);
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

/// How much of an answer `texts` take.
pub fn length_given_back(texts: &[TakenText]) -> usize {
    utf16::len(&numbered(texts))
}

/// The refusal of a write that removes the file of `slug` whole and cannot give back its unread text,
/// made before anyone is asked. A guard that names another version answers first: the caller has not
/// seen the text this is about.
pub fn too_much_before_asking(
    guard: &SentGuard,
    slug: &str,
    source: &SourceDocument,
) -> Option<ToolError> {
    let too_large = unread_notice(slug, source).err()?;
    Some(guard.stale_as_read(slug, source).unwrap_or(too_large))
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

/// What a rename says, in its preview too, of the body of the file it replaces, which its answer
/// does not carry; `None` when that file has no body.
pub fn replaced_body_notice(slug: &str, source: &SourceDocument) -> Option<String> {
    let length = utf16::len(whitespace::trim(&source.body()));
    (length > 0).then(|| {
        format!(
            "This answer does not carry the body of {slug}.md ({} characters), which the rename replaces: after it, that body is only in the file's version history (git), as last committed.",
            grouped(length)
        )
    })
}
