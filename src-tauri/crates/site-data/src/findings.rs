//! `site-data findings`: what the site's vault generator records of each note beside its text, by
//! the rules the app reads a note by (`open_folder::document_row`), so the bundled manifest and an
//! opened folder say the same of one file: its meaning finding codes, whether a definition stands
//! where no first paragraph could be read, and its excerpt.
//!
//! ```text
//! stdin   [{"path":"capabilities/search.md","text":"---\nkind: capability\n…"}, …]
//! stdout  [{"meaningFindings":["boundary-missing"],"excerpt":"…"}, …]   one per note, in order
//! ```
//!
//! `path` is the note's place in its vault, ending `.md`: the kind-folder finding reads it.

use std::io::Read;

use answer_format::whitespace::is_whitespace;
use open_folder::{document_row, excerpt};
use serde::{Deserialize, Serialize};
use vault_document::Document;

/// Why the notes were not answered.
#[derive(Debug, thiserror::Error)]
pub(crate) enum FindingsRefusal {
    #[error("the notes could not be read: {0}")]
    Input(#[from] std::io::Error),
    #[error("the notes are not a JSON list of {{path, text}}: {0}")]
    Json(#[from] serde_json::Error),
    #[error("note {0} has a path that does not end in .md")]
    NotANote(usize),
}

#[derive(Debug, Deserialize)]
struct Note {
    path: String,
    text: String,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Findings {
    /// Absent for a note without `kind:`, which is no concept.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meaning_findings: Option<Vec<&'static str>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub definition_unread: Option<bool>,
    pub excerpt: String,
}

/// `# Heading`: a line of `#`s and then a space.
fn is_heading_line(line: &str) -> bool {
    let after_marks = line.trim_start_matches('#');
    after_marks.len() < line.len() && after_marks.starts_with(is_whitespace)
}

/// A table's separator row or a rule: dashes, pipes, colons and spaces, two dashes together.
fn is_rule_line(line: &str) -> bool {
    line.contains("--")
        && line
            .chars()
            .all(|character| is_whitespace(character) || matches!(character, '|' | ':' | '-'))
}

fn without_bullet(line: &str) -> &str {
    let indented = line.trim_start_matches(is_whitespace);
    indented
        .strip_prefix(['-', '\u{2022}'])
        .filter(|rest| rest.starts_with(is_whitespace))
        .map_or(line, |rest| rest.trim_start_matches(is_whitespace))
}

/// The body as one run of prose for [`excerpt`]: no headings, rules or list bullets, which only a
/// whole body has. O(body).
fn prose_of(body: &str) -> String {
    body.split('\n')
        .filter(|line| !is_heading_line(line) && !is_rule_line(line))
        .map(without_bullet)
        .collect::<Vec<_>>()
        .join("\n")
}

/// What the generator records of the note at `path` with `text`. O(text).
pub(crate) fn findings_of(path: &str, text: &str) -> Findings {
    let body = Document::from_text(text).body().into_owned();
    let row = document_row(path, text.as_bytes().to_vec(), 0);
    Findings {
        meaning_findings: row.meaning_findings,
        definition_unread: row.definition_unread,
        excerpt: excerpt(&prose_of(&body)),
    }
}

/// The findings of each note `input` lists, as a JSON list in the same order.
pub(crate) fn answer(input: &mut dyn Read) -> Result<Vec<u8>, FindingsRefusal> {
    let mut bytes = Vec::new();
    input.read_to_end(&mut bytes)?;
    let notes: Vec<Note> = serde_json::from_slice(&bytes)?;
    let mut answered = Vec::with_capacity(notes.len());
    for (at, note) in notes.iter().enumerate() {
        if !note.path.ends_with(".md") {
            return Err(FindingsRefusal::NotANote(at));
        }
        answered.push(findings_of(&note.path, &note.text));
    }
    Ok(serde_json::to_vec(&answered)?)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, reason = "a test: a bad case should fail loudly")]

    use super::{answer, findings_of};

    #[test]
    fn a_concept_carries_its_codes_and_a_plain_document_none() {
        let thin = findings_of(
            "capabilities/search.md",
            "---\nkind: capability\ntitle: Search\n---\n# Search\n",
        );
        let codes = thin.meaning_findings.unwrap();
        assert!(codes.contains(&"definition-missing"), "{codes:?}");
        assert!(codes.contains(&"boundary-missing"), "{codes:?}");

        let outside = findings_of("search.md", "---\nkind: capability\ntitle: Search\n---\n");
        assert!(outside
            .meaning_findings
            .unwrap()
            .contains(&"slug-outside-kind-folder"));

        let plain = findings_of("guide/start.md", "# Start\n\nRead this first.\n");
        assert_eq!(plain.meaning_findings, None);
        assert_eq!(plain.definition_unread, None);
    }

    #[test]
    fn a_definition_under_its_heading_is_unread_when_no_first_paragraph_is() {
        let text = "---\nkind: domain\ntitle: Billing\n---\n## Definition\n\n- Charges a card.\n";
        assert_eq!(
            findings_of("domains/billing.md", text).definition_unread,
            Some(true)
        );
    }

    #[test]
    fn the_excerpt_reads_the_body_as_prose() {
        let text =
            "# Title\n\n- A **bold** item\n\n| a | b |\n|---|---|\n| c | d |\n\n```\n# code\n```\n";
        assert_eq!(
            findings_of("guide/x.md", text).excerpt,
            "A bold item \u{b7} a \u{b7} b \u{b7} c \u{b7} d"
        );
        let long = format!("---\ntitle: Long\n---\n{}", "word ".repeat(100));
        assert_eq!(
            findings_of("guide/long.md", &long).excerpt,
            format!("{}\u{2026}", ["word"; 64].join(" "))
        );
    }

    #[test]
    fn notes_are_answered_in_order_and_a_path_that_is_no_note_is_refused() {
        let input = br#"[{"path":"a.md","text":"one"},{"path":"b.md","text":"two"}]"#;
        let answered: serde_json::Value =
            serde_json::from_slice(&answer(&mut &input[..]).unwrap()).unwrap();
        assert_eq!(answered[0]["excerpt"], "one");
        assert_eq!(answered[1]["excerpt"], "two");

        let refused = br#"[{"path":"a.txt","text":"one"}]"#;
        assert!(answer(&mut &refused[..]).is_err());
    }
}
