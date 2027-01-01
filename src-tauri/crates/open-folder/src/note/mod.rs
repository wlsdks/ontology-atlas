//! What a note's text says, read once and dropped: the row of the note is all that is kept.

mod competency;
mod excerpt;
mod links;
mod not_mapped;
mod prose;

use std::collections::HashSet;
use std::sync::Arc;

use answer_format::whitespace::{is_whitespace, trim};
use vault_document::schema::{folder_for_kind, review_currentness};
use vault_document::{
    Document, RawShape, body_findings, first_heading, lead_paragraph, named_files, nfc,
    recorded_titles, tail_of,
};

use crate::rows::DocumentRow;

pub use excerpt::excerpt;
pub use prose::DefinitionPlace;

/// Whether the line that gives the title is the one that cannot be read: what is left of it, such
/// as `[unclosed`, is no name, so the note goes by its file name.
fn title_line_is_broken(document: &Document) -> bool {
    document.diagnostics().iter().any(|fault| {
        document
            .raw()
            .lines()
            .nth(fault.line.saturating_sub(1))
            .and_then(|line| line.split_once(':'))
            .is_some_and(|(key, _)| trim(key) == "title")
    })
}

/// Whether a name out of a file that is not UTF-8 still says something: `caf\u{fffd}` does, and one
/// with more marks for unreadable bytes than letters names nothing.
fn reads_as_a_name(name: &str) -> bool {
    let unreadable = name
        .chars()
        .filter(|&character| character == '\u{fffd}')
        .count();
    let readable = name
        .chars()
        .filter(|character| character.is_alphanumeric())
        .count();
    unreadable <= readable
}

/// The row of the note at `path` (spelled NFC, ending `.md`), O(bytes).
pub fn document_row(path: &str, bytes: Vec<u8>, mtime: i64) -> DocumentRow {
    let document = Document::from_bytes(bytes);
    let body = document.body();
    let frontmatter = document.frontmatter();
    let slug: Arc<str> = path.strip_suffix(".md").unwrap_or(path).into();

    let is_readable =
        |name: &&str| !name.is_empty() && (document.is_exact() || reads_as_a_name(name));
    let title: Arc<str> = if title_line_is_broken(&document) {
        tail_of(&slug).into()
    } else {
        frontmatter
            .text("title")
            .filter(is_readable)
            .or_else(|| first_heading(&body).filter(is_readable))
            .unwrap_or_else(|| tail_of(&slug))
            .into()
    };
    let kind = trim(frontmatter.text("kind").unwrap_or_default());
    let definition_preview = lead_paragraph(&body, &recorded_titles(frontmatter))
        .map(|paragraph| paragraph.text)
        .filter(|text| !text.is_empty());
    let is_unread =
        !kind.is_empty() && definition_preview.is_none() && prose::holds_a_definition(&body);

    DocumentRow {
        title: title.clone(),
        description: frontmatter.text("description").map(Arc::from),
        tags: tags(frontmatter.get("tags")),
        diagnostics: document.diagnostics().to_vec(),
        frontmatter_unclosed: (document.shape() == RawShape::Unclosed).then_some(true),
        not_utf8: (!document.is_exact()).then_some(true),
        definition_unread: is_unread.then_some(true),
        meaning_evidence_paths: (frontmatter.text("kind") == Some("project"))
            .then(|| competency::evidence_paths(&body)),
        meaning_findings: (!kind.is_empty()).then(|| finding_codes(kind, &slug, &title, &body)),
        cites_read_lines: (kind == "capability").then(|| prose::cites_read_lines(&body)),
        not_mapped_areas: (kind == "project")
            .then(|| not_mapped::areas(&body))
            .flatten(),
        links_out: links::targets(&body, &slug),
        files_named: if kind.is_empty() {
            Vec::new()
        } else {
            files_named(&body)
        },
        review: review_currentness(frontmatter, &body),
        definition_preview: definition_preview.map(Arc::from),
        path: path.into(),
        slug,
        mtime,
        frontmatter: document.into_frontmatter(),
    }
}

/// O(bytes of the body).
fn files_named(body: &str) -> Vec<Arc<str>> {
    let mut seen = HashSet::new();
    named_files(body)
        .map(nfc)
        .filter(|path| seen.insert(path.clone()))
        .map(Arc::from)
        .collect()
}

fn tags(value: Option<&vault_document::frontmatter::Value>) -> Vec<Arc<str>> {
    use vault_document::frontmatter::Value;
    match value {
        Some(Value::List(tags)) => tags.iter().map(|tag| tag.as_str().into()).collect(),
        Some(Value::Text(text)) => text
            .split(is_whitespace)
            .filter(|tag| !tag.is_empty())
            .map(Arc::from)
            .collect(),
        _ => Vec::new(),
    }
}

fn finding_codes(kind: &str, slug: &str, title: &str, body: &str) -> Vec<&'static str> {
    let mut codes: Vec<&'static str> = body_findings(kind, slug, title, body)
        .into_iter()
        .map(|finding| finding.code)
        .collect();
    let folder = folder_for_kind(kind);
    if !folder.is_empty() && !slug.starts_with(folder) {
        codes.push("slug-outside-kind-folder");
    }
    codes
}

#[cfg(test)]
mod tests {
    use super::*;

    fn title_of(text: &str) -> String {
        document_row(
            "organization/roles/broken-holder.md",
            text.as_bytes().to_vec(),
            0,
        )
        .title
        .to_string()
    }

    #[test]
    fn a_note_whose_title_line_cannot_be_read_goes_by_its_file_name() {
        for broken in ["[unclosed", "{unclosed", "\"never closed"] {
            assert_eq!(
                title_of(&format!(
                    "---\ntype: role\ntitle: {broken}\n---\n\n# Heading\n"
                )),
                "broken-holder"
            );
        }
    }

    #[test]
    fn a_note_in_another_encoding_goes_by_its_file_name_unless_its_name_reads() {
        let named = |title: &[u8]| {
            let bytes = [b"---\ntitle: ", title, b"\n---\n\n\xb0\xe1\n"].concat();
            document_row("capabilities/checkout.md", bytes, 0).title
        };
        assert_eq!(&*named(b"\xb0\xe1\xc1\xa6"), "checkout");
        // Two bytes of a Korean word can read as one Latin letter.
        assert_eq!(&*named(b"\xc8\xb8\xbf\xf8"), "checkout");
        assert_eq!(&*named(b"Checkout flow"), "Checkout flow");
        assert_eq!(&*named(b"caf\xe9"), "caf\u{fffd}");
    }

    #[test]
    fn a_fault_on_another_line_leaves_a_readable_title() {
        assert_eq!(
            title_of("---\ntitle: Finance lead\ntags: [unclosed\n---\n"),
            "Finance lead"
        );
    }
}
