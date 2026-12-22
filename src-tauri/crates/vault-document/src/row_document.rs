//! What a document with a For you row already says, so the person can answer on that screen: its
//! definition, what it covers and leaves out, what else it does not know, and where its code
//! starts. Read from the text the row's label already opened.
//!
//! Only `## Includes` and `## Excludes` are read for the boundary, not the validator's synonyms:
//! a `## Boundary` or `## Constraints` may hold both sides, and one side of it must not be shown
//! as the other. A starter placeholder nobody filled is no item.

use answer_format::whitespace::trim;
use serde::Serialize;

use crate::body_findings::{is_placeholder_line, is_section_named, kind_placeholders};
use crate::document::Document;
use crate::lead_paragraph::lead_paragraph;
use crate::section_items::{SectionItem, section_items};
use crate::title_heading::recorded_titles;

/// What one document with a kept or question row says.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RowDocument {
    /// The document's slug, `/` separated on every system.
    pub slug: String,
    /// Its first paragraph, whole; `None` when it has none.
    pub definition: Option<String>,
    /// The items under `## Excludes`, in order.
    pub excludes: Vec<String>,
    /// The items under `## Includes`, in order.
    pub includes: Vec<String>,
    /// Its other open uncertainty lines, in line order: what a read or a run settles, never a
    /// question.
    pub unverified: Vec<UnverifiedLine>,
    /// The frontmatter's `path`, as written.
    pub path: Option<String>,
    /// The characters (not bytes) of the definition, both lists and the unverified lines.
    pub reading_chars: usize,
}

/// An uncertainty line a read or a run settles, not a person.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnverifiedLine {
    /// The 1-based line of the file it starts on.
    pub line: usize,
    pub statement: String,
}

impl RowDocument {
    /// What `document`, read as `slug`, says beside its `unverified` lines. O(its bytes).
    pub(crate) fn of(slug: &str, document: &Document, unverified: Vec<UnverifiedLine>) -> Self {
        let frontmatter = document.frontmatter();
        let body = document.body();
        let kind = frontmatter.text("kind").unwrap_or_default();
        let definition = lead_paragraph(&body, &recorded_titles(frontmatter))
            .map(|paragraph| paragraph.text)
            .filter(|text| !text.is_empty());
        let includes = listed_under("includes", kind, &body);
        let excludes = listed_under("excludes", kind, &body);
        let reading_chars = definition
            .iter()
            .chain(&excludes)
            .chain(unverified.iter().map(|line| &line.statement))
            .chain(&includes)
            .map(|text| text.chars().count())
            .sum();
        Self {
            slug: slug.to_string(),
            definition,
            excludes,
            includes,
            unverified,
            path: frontmatter
                .text("path")
                .map(trim)
                .filter(|path| !path.is_empty())
                .map(str::to_string),
            reading_chars,
        }
    }
}

/// The items of the section headed `name` that a writer filled.
fn listed_under(name: &str, kind: &str, body: &str) -> Vec<String> {
    let placeholders = kind_placeholders(kind);
    section_items(body, 1, |heading| is_section_named(heading, name))
        .iter()
        .map(SectionItem::text)
        .filter(|text| !is_placeholder_line(text, placeholders))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::starter_body::starter_body;

    fn read(text: &str) -> RowDocument {
        RowDocument::of("capabilities/x", &Document::from_text(text), Vec::new())
    }

    #[test]
    fn a_document_with_every_section_says_all_of_it() {
        let text = "---\nkind: capability\ntitle: Import\npath: src/import.ts\n---\n# Import\n\nReads a file\nof orders.\n\n## Includes\n- CSV files,\n  one order a row.\n- Retries.\n\n## Excludes\n- Refunds.\n";
        let unverified = vec![UnverifiedLine {
            line: 20,
            statement: "Run it.".to_string(),
        }];
        assert_eq!(
            RowDocument::of(
                "capabilities/import",
                &Document::from_text(text),
                unverified
            ),
            RowDocument {
                slug: "capabilities/import".to_string(),
                definition: Some("Reads a file of orders.".to_string()),
                excludes: vec!["Refunds.".to_string()],
                includes: vec![
                    "CSV files, one order a row.".to_string(),
                    "Retries.".to_string(),
                ],
                unverified: vec![UnverifiedLine {
                    line: 20,
                    statement: "Run it.".to_string(),
                }],
                path: Some("src/import.ts".to_string()),
                reading_chars: 23 + 8 + 27 + 8 + 7,
            }
        );
    }

    #[test]
    fn each_missing_part_is_empty_and_leaves_the_others() {
        let no_definition =
            read("---\nkind: capability\n---\n## Includes\n- A.\n\n## Excludes\n- B.\n");
        assert_eq!(no_definition.definition, None);
        assert_eq!(no_definition.path, None);
        assert_eq!(no_definition.includes, vec!["A."]);
        assert_eq!(no_definition.excludes, vec!["B."]);

        let no_includes = read("---\nkind: capability\n---\nLead.\n\n## Excludes\n- B.\n");
        assert_eq!(no_includes.definition.as_deref(), Some("Lead."));
        assert!(no_includes.includes.is_empty());
        assert_eq!(no_includes.excludes, vec!["B."]);

        let no_excludes = read("---\nkind: capability\n---\nLead.\n\n## Includes\n- A.\n");
        assert_eq!(no_excludes.includes, vec!["A."]);
        assert!(no_excludes.excludes.is_empty());
    }

    #[test]
    fn a_heading_that_may_hold_both_sides_is_not_read_as_one() {
        let document =
            read("---\nkind: capability\n---\n## Constraints: what a write refuses\n- A.\n");
        assert!(document.includes.is_empty());
        assert!(document.excludes.is_empty());
        let marked = read("---\nkind: capability\n---\n## **Includes**:\r\n- A.\r\n");
        assert_eq!(marked.includes, vec!["A."]);
    }

    #[test]
    fn a_starter_placeholder_is_no_item() {
        let starter = starter_body("capability", "Import").expect("a starter");
        let document = read(&format!("---\nkind: capability\n---\n{starter}"));
        assert!(starter.contains("## Includes"));
        assert!(document.includes.is_empty(), "{:?}", document.includes);
        assert!(document.excludes.is_empty(), "{:?}", document.excludes);
    }

    #[test]
    fn korean_text_counts_characters_not_bytes() {
        let document = read("---\nkind: capability\n---\n환불을 받는다.\n\n## Excludes\n- 결제\n");
        assert_eq!(document.reading_chars, 8 + 2);
    }
}
