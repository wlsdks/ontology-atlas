//! `evidence_checked:`, the one line a recheck may add to a concept.

use vault_document::Document;

use crate::document_edit::KeyChange;
use crate::editor::editor_edit_frontmatter;
use crate::setting::Setting;

pub const EVIDENCE_CHECKED_KEY: &str = "evidence_checked";

/// `raw` saying its evidence was checked at `commit`. `None` when the note has no closed
/// frontmatter, or when the edit would change anything a reader sees but that line.
pub fn mark_evidence_checked(raw: &str, commit: &str) -> Option<String> {
    let document = Document::from_text(raw);
    document.insertion_point()?;
    let change = KeyChange::set(EVIDENCE_CHECKED_KEY, Setting::text(commit));
    let after = editor_edit_frontmatter(raw, &[change]);
    let marked = Document::from_text(&after);
    let is_marked = marked.frontmatter().text(EVIDENCE_CHECKED_KEY) == Some(commit)
        && others(&marked).eq(others(&document))
        && lines_without_mark(&after).eq(lines_without_mark(raw));
    is_marked.then_some(after)
}

fn others(
    document: &Document,
) -> impl Iterator<Item = (&str, &vault_document::frontmatter::Value)> {
    document
        .frontmatter()
        .iter()
        .map(|(key, value)| (key.as_str(), value))
        .filter(|(key, _)| *key != EVIDENCE_CHECKED_KEY)
}

fn lines_without_mark(text: &str) -> impl Iterator<Item = &str> {
    text.split_inclusive('\n').filter(|line| {
        !line
            .strip_prefix(EVIDENCE_CHECKED_KEY)
            .is_some_and(|rest| rest.starts_with(':'))
    })
}

#[cfg(test)]
mod tests {
    use super::mark_evidence_checked;

    #[test]
    fn one_line_is_added_or_moved_and_every_other_byte_stays() {
        let note =
            "---\r\nkind: capability\r\nevidence:\r\n  - src/pay.ts # why\r\n---\r\nPays.   \r\n";
        let (first, second) = ("a".repeat(40), "1234567".to_string());
        let marked = mark_evidence_checked(note, &first).expect("marks");
        assert_eq!(
            marked,
            note.replace(
                "---\r\nPays",
                &format!("evidence_checked: {first}\r\n---\r\nPays")
            )
        );
        assert_eq!(
            mark_evidence_checked(&marked, &second),
            mark_evidence_checked(note, &second)
        );
    }

    #[test]
    fn a_note_with_no_closed_frontmatter_is_left() {
        assert_eq!(mark_evidence_checked("No frontmatter.\n", "a1"), None);
        assert_eq!(mark_evidence_checked("---\nkind: capability\n", "a1"), None);
    }

    #[test]
    fn a_mark_written_over_several_lines_is_left() {
        let note = "---\nkind: capability\nevidence_checked:\n  - a1\n  - b2\n---\n";
        assert_eq!(mark_evidence_checked(note, "c3"), None);
    }
}
