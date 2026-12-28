//! What a vault's concept documents record that they do not know: every open item of each
//! document's uncertainty section, and one row for each document a person reserved. The Unknowns
//! screen reads the rows, the rail only their counts; nothing here writes.
//!
//! The files are the vault walk's (no hidden name, nothing under `sources/`), read on the reader
//! threads; a document under `wiki/` keeps its open questions for the wiki and is not read.

use std::collections::HashSet;

use confined_files::{ConfinedPath, MarkdownListing, VaultRoot, utf16_order};
use serde::Serialize;

use crate::document::{Document, RawShape};
use crate::frontmatter::Frontmatter;
use crate::reader_threads::{Reading, read_on_reader_threads};
use crate::schema::{REVIEW_NOTE_KEY, REVIEW_STATE_HUMAN_DECIDES, REVIEW_STATE_KEY};
use crate::uncertainty_items::{UnknownState, uncertainty_items};

/// The folder of wiki pages, whose open questions are answered from sources, not code.
pub(crate) const WIKI_FOLDER: &str = "wiki/";

/// One unknown as the screen lists it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UnknownRow {
    /// The document's slug, `/` separated on every system.
    pub slug: String,
    /// The 1-based line the item starts on; `None` for a reservation, which is the whole
    /// document's.
    pub line: Option<usize>,
    pub statement: String,
    pub state: UnknownState,
    /// The repository paths the statement names in backticks, in order, each once.
    pub paths: Vec<String>,
}

/// Every unknown of a vault, ordered by slug, then line, a document's reservation first; and how
/// many concept documents were read and how many could not be.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordedUnknowns {
    pub rows: Vec<UnknownRow>,
    pub documents_read: usize,
    pub documents_unreadable: usize,
}

/// How many rows of each figure the vault records, from the same walk as `recorded_unknowns`
/// without carrying a row's text: what the rail counts.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordedUnknownCounts {
    pub unread: usize,
    pub needs_run: usize,
    /// Questions and reserved documents: the rows a person answers.
    pub for_you: usize,
    pub documents_read: usize,
    pub documents_unreadable: usize,
}

impl RecordedUnknownCounts {
    fn count(&mut self, state: UnknownState) {
        match state {
            UnknownState::Unread => self.unread += 1,
            UnknownState::NeedsRun => self.needs_run += 1,
            UnknownState::Question | UnknownState::Raised => self.for_you += 1,
        }
    }
}

/// What one listed file came to.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum DocumentUnknowns<T> {
    /// Gone since the listing, or no longer a regular file.
    Gone,
    /// No `kind:`: a README, a note, a page of prose.
    NotAConcept,
    /// The system refused the read, or the frontmatter opens and never closes.
    Unreadable,
    Concept(T),
}

/// The unknowns of every concept document of the vault at `root`. A file that cannot be read is
/// counted, never a failure of the call.
pub fn recorded_unknowns(root: &VaultRoot) -> RecordedUnknowns {
    recorded_unknowns_listed(root, &root.markdown_listing())
}

/// `recorded_unknowns` of the files `listing` holds, for a caller that reads more of them.
pub(crate) fn recorded_unknowns_listed(
    root: &VaultRoot,
    listing: &MarkdownListing,
) -> RecordedUnknowns {
    gathered(walk_concepts(root, listing, document_unknowns))
}

/// Every file of `listing` the walk reads as a concept, beside its slug: none under `wiki/`.
pub(crate) fn concept_files<'listing>(
    root: &VaultRoot,
    listing: &'listing MarkdownListing,
) -> Vec<(&'listing ConfinedPath, String)> {
    listing
        .files()
        .iter()
        .filter_map(|file| {
            let slug = root.slug_of(file)?;
            (!slug.starts_with(WIKI_FOLDER)).then_some((file, slug))
        })
        .collect()
}

/// `recorded_unknowns` of notes a caller holds as text, each beside its slug: the bundled example,
/// which has no folder to walk.
pub fn recorded_unknowns_in(notes: Vec<(String, String)>) -> RecordedUnknowns {
    gathered(
        notes
            .into_iter()
            .filter(|(slug, _)| !slug.starts_with(WIKI_FOLDER))
            .map(|(slug, text)| document_unknowns(&slug, text.into_bytes())),
    )
}

fn gathered(
    documents: impl IntoIterator<Item = DocumentUnknowns<Vec<UnknownRow>>>,
) -> RecordedUnknowns {
    let mut recorded = RecordedUnknowns::default();
    for document in documents {
        match document {
            DocumentUnknowns::Concept(rows) => {
                recorded.documents_read += 1;
                recorded.rows.extend(rows);
            }
            DocumentUnknowns::Unreadable => recorded.documents_unreadable += 1,
            DocumentUnknowns::Gone | DocumentUnknowns::NotAConcept => {}
        }
    }
    // Stable, and `None` sorts before every line, so a reservation leads its document's rows.
    recorded.rows.sort_by(|left, right| {
        utf16_order(&left.slug, &right.slug).then(left.line.cmp(&right.line))
    });
    recorded
}

/// The figures of `recorded_unknowns(root)`, counted per document as it is read; no row is kept.
pub fn recorded_unknown_counts(root: &VaultRoot) -> RecordedUnknownCounts {
    let mut counts = RecordedUnknownCounts::default();
    let listing = root.markdown_listing();
    for document in walk_concepts(root, &listing, |_, bytes| document_states(bytes)) {
        match document {
            DocumentUnknowns::Concept(states) => {
                counts.documents_read += 1;
                for state in states {
                    counts.count(state);
                }
            }
            DocumentUnknowns::Unreadable => counts.documents_unreadable += 1,
            DocumentUnknowns::Gone | DocumentUnknowns::NotAConcept => {}
        }
    }
    counts
}

/// Every file of `listing` but `wiki/`, read on the reader threads and given to `read` with its
/// slug.
pub(crate) fn walk_concepts<T: Send>(
    root: &VaultRoot,
    listing: &MarkdownListing,
    read: impl Fn(&str, Vec<u8>) -> DocumentUnknowns<T> + Sync,
) -> Vec<DocumentUnknowns<T>> {
    let files = concept_files(root, listing);
    read_on_reader_threads(
        &files,
        |(file, _)| {
            let snapshot = file.read_snapshot();
            let bytes = snapshot
                .as_ref()
                .ok()
                .and_then(Option::as_ref)
                .map_or(0, |snapshot| snapshot.bytes.len());
            Reading {
                value: snapshot,
                bytes,
            }
        },
        |(_, slug), snapshot| match snapshot {
            Ok(Some(snapshot)) => read(slug, snapshot.bytes),
            Ok(None) => DocumentUnknowns::Gone,
            Err(_) => DocumentUnknowns::Unreadable,
        },
    )
}

/// A concept document as `read_concept` hands it on.
pub(crate) struct ConceptText<'a> {
    pub(crate) frontmatter: &'a Frontmatter,
    pub(crate) kind: &'a str,
    pub(crate) body: &'a str,
    /// The line of the file `body` starts on.
    pub(crate) first_line: usize,
}

/// What `read` makes of the file `bytes` when it is a concept document.
pub(crate) fn read_concept<T>(
    bytes: Vec<u8>,
    read: impl FnOnce(&ConceptText) -> T,
) -> DocumentUnknowns<T> {
    let document = Document::from_bytes(bytes);
    if document.shape() == RawShape::Unclosed {
        return DocumentUnknowns::Unreadable;
    }
    let frontmatter = document.frontmatter();
    let Some(kind) = frontmatter.text("kind").filter(|kind| !kind.is_empty()) else {
        return DocumentUnknowns::NotAConcept;
    };
    let raw = document.raw();
    let body_range = document.body_range();
    let lines_before_body = raw
        .get(..body_range.start)
        .map_or(0, |head| head.bytes().filter(|byte| *byte == b'\n').count());
    DocumentUnknowns::Concept(read(&ConceptText {
        frontmatter,
        kind,
        body: raw.get(body_range).unwrap_or_default(),
        first_line: lines_before_body + 1,
    }))
}

/// The states of the file `bytes`'s rows, a reservation first, without their text.
fn document_states(bytes: Vec<u8>) -> DocumentUnknowns<Vec<UnknownState>> {
    read_concept(bytes, |concept| {
        let mut states = Vec::new();
        if concept.frontmatter.text(REVIEW_STATE_KEY) == Some(REVIEW_STATE_HUMAN_DECIDES) {
            states.push(UnknownState::Raised);
        }
        states.extend(
            uncertainty_items(concept.kind, concept.body, concept.first_line)
                .into_iter()
                .map(|item| item.state),
        );
        states
    })
}

/// The rows of the file `bytes` read as `slug`.
fn document_unknowns(slug: &str, bytes: Vec<u8>) -> DocumentUnknowns<Vec<UnknownRow>> {
    read_concept(bytes, |concept| {
        let frontmatter = concept.frontmatter;
        let mut rows = Vec::new();
        if frontmatter.text(REVIEW_STATE_KEY) == Some(REVIEW_STATE_HUMAN_DECIDES) {
            rows.push(UnknownRow {
                slug: slug.to_string(),
                line: None,
                statement: frontmatter
                    .truthy(REVIEW_NOTE_KEY)
                    .map_or_default(crate::frontmatter::Value::display_text),
                state: UnknownState::Raised,
                paths: Vec::new(),
            });
        }
        rows.extend(
            uncertainty_items(concept.kind, concept.body, concept.first_line)
                .into_iter()
                .map(|item| UnknownRow {
                    slug: slug.to_string(),
                    line: Some(item.line),
                    paths: paths_named(&item.statement),
                    statement: item.statement,
                    state: item.state,
                }),
        );
        rows
    })
}

/// The backticked tokens of `statement` that read as repository paths, in order, each once; a
/// `:L12` or `#L12` cite after a file name is left off. O(n) in its characters.
fn paths_named(statement: &str) -> Vec<String> {
    let closed_spans = statement.matches('`').count() / 2;
    let mut seen: HashSet<&str> = HashSet::new();
    let mut paths: Vec<String> = Vec::new();
    for token in statement.split('`').skip(1).step_by(2).take(closed_spans) {
        if let Some(path) = repository_path(token)
            && seen.insert(path)
        {
            paths.push(path.to_string());
        }
    }
    paths
}

/// `token` as a path below a repository: relative, with a `/`, and either a folder (a trailing
/// `/`) or a file whose name has an extension with a letter in it.
fn repository_path(token: &str) -> Option<&str> {
    let is_relative_path = token.contains('/')
        && !token.starts_with('/')
        && !token.contains("://")
        && !token.contains(char::is_whitespace);
    if !is_relative_path {
        return None;
    }
    if token.ends_with('/') {
        return Some(token);
    }
    let (folder, file) = token.rsplit_once('/')?;
    let file_name = file.split([':', '#']).next().unwrap_or(file);
    let (stem, extension) = file_name.rsplit_once('.')?;
    let has_extension = !stem.is_empty()
        && extension
            .chars()
            .all(|character| character.is_ascii_alphanumeric())
        && extension
            .chars()
            .any(|character| character.is_ascii_alphabetic());
    has_extension
        .then(|| token.get(..folder.len() + 1 + file_name.len()))
        .flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rows_of(slug: &str, text: &str) -> Vec<UnknownRow> {
        match document_unknowns(slug, text.as_bytes().to_vec()) {
            DocumentUnknowns::Concept(rows) => rows,
            other => panic!("not a concept: {other:?}"),
        }
    }

    fn row(slug: &str, line: Option<usize>, statement: &str, state: UnknownState) -> UnknownRow {
        UnknownRow {
            slug: slug.to_string(),
            line,
            statement: statement.to_string(),
            state,
            paths: Vec::new(),
        }
    }

    #[test]
    fn lines_count_from_the_top_of_the_file_through_the_frontmatter() {
        let text =
            "---\nkind: capability\ntitle: Sync\n---\n# Sync\n\n## Uncertainty\n\n- Not read.\n";
        assert_eq!(
            rows_of("capabilities/sync", text),
            vec![row(
                "capabilities/sync",
                Some(9),
                "Not read.",
                UnknownState::Unread
            )]
        );
    }

    #[test]
    fn a_reserved_document_raises_its_note_first_and_keeps_its_own_items() {
        let text = "---\nkind: domain\nreview_state: human_decides\nreview_note: Split it?\n---\n## Uncertainty\n- [ ] Run it.\n";
        assert_eq!(
            rows_of("domains/shop", text),
            vec![
                row("domains/shop", None, "Split it?", UnknownState::Raised),
                row("domains/shop", Some(7), "Run it.", UnknownState::NeedsRun),
            ]
        );
    }

    #[test]
    fn a_reservation_without_a_note_raises_an_empty_statement() {
        let text = "---\nkind: element\nreview_state: human_decides\n---\nBody.\n";
        assert_eq!(
            rows_of("elements/cache", text),
            vec![row("elements/cache", None, "", UnknownState::Raised)]
        );
        let confirmed = "---\nkind: element\nreview_state: confirmed\n---\nBody.\n";
        assert_eq!(rows_of("elements/cache", confirmed), vec![]);
    }

    #[test]
    fn crlf_frontmatter_keeps_the_file_line_numbers() {
        let text = "---\r\nkind: capability\r\n---\r\n## Uncertainty\r\n- One?\r\n";
        assert_eq!(
            rows_of("capabilities/one", text),
            vec![row(
                "capabilities/one",
                Some(5),
                "One?",
                UnknownState::Question
            )]
        );
    }

    #[test]
    fn a_file_without_a_kind_is_no_concept_and_an_unclosed_frontmatter_is_unreadable() {
        let note = document_unknowns(
            "notes/a",
            b"---\ntitle: A\n---\n## Uncertainty\n- x\n".to_vec(),
        );
        assert_eq!(note, DocumentUnknowns::NotAConcept);
        let plain = document_unknowns("README", b"# Readme\n".to_vec());
        assert_eq!(plain, DocumentUnknowns::NotAConcept);
        let broken =
            document_unknowns("domains/b", b"---\nkind: domain\n## Uncertainty\n".to_vec());
        assert_eq!(broken, DocumentUnknowns::Unreadable);
    }

    #[test]
    fn backticked_repository_paths_are_named_once_in_order() {
        let statement = "Read `src/b.rs:L3-L9` then `src/a.ts`, `src/b.rs`, `docs/`, \
                         `vault_document::schema`, `https://x.io/a.md`, `/etc/hosts.txt`, \
                         `a/b c.md`, `v1/2.5`, `.github/ci.yml#L4` and `src/never";
        assert_eq!(
            paths_named(statement),
            vec!["src/b.rs", "src/a.ts", "docs/", ".github/ci.yml"]
        );
    }

    #[test]
    fn one_item_naming_a_hundred_thousand_paths_names_each_once_in_order() {
        let statement: String = (0..100_000)
            .map(|index| format!("`src/f{index}.rs` "))
            .chain(std::iter::once("`src/f0.rs`".to_string()))
            .collect();
        let paths = paths_named(&statement);
        assert_eq!(paths.len(), 100_000);
        assert_eq!(paths.first().map(String::as_str), Some("src/f0.rs"));
        assert_eq!(paths.last().map(String::as_str), Some("src/f99999.rs"));
    }

    #[test]
    fn the_counts_are_the_rows_figures_and_serialize_for_the_rail() {
        let text = "---\nkind: domain\nreview_state: human_decides\n---\n## Uncertainty\n- Read?\n- [ ] Run.\n- Not read.\n";
        let rows = rows_of("domains/shop", text);
        let DocumentUnknowns::Concept(states) = document_states(text.as_bytes().to_vec()) else {
            panic!("not a concept");
        };
        assert_eq!(states, rows.iter().map(|row| row.state).collect::<Vec<_>>());
        let mut counts = RecordedUnknownCounts::default();
        for state in states {
            counts.count(state);
        }
        assert_eq!(
            serde_json::to_value(&counts).expect("json"),
            serde_json::json!({
                "unread": 1,
                "needsRun": 1,
                "forYou": 2,
                "documentsRead": 0,
                "documentsUnreadable": 0,
            })
        );
    }

    #[test]
    fn the_answer_serializes_in_the_shape_the_screen_reads() {
        let recorded = RecordedUnknowns {
            rows: vec![UnknownRow {
                paths: vec!["src/a.rs".to_string()],
                ..row(
                    "capabilities/a",
                    Some(3),
                    "Run `src/a.rs`.",
                    UnknownState::NeedsRun,
                )
            }],
            documents_read: 1,
            documents_unreadable: 0,
        };
        let raised = row("capabilities/a", None, "", UnknownState::Raised);
        assert_eq!(
            serde_json::to_value(&recorded).expect("json"),
            serde_json::json!({
                "rows": [{
                    "slug": "capabilities/a",
                    "line": 3,
                    "statement": "Run `src/a.rs`.",
                    "state": "needsRun",
                    "paths": ["src/a.rs"],
                }],
                "documentsRead": 1,
                "documentsUnreadable": 0,
            })
        );
        let raised_json = serde_json::to_value(&raised).expect("json");
        assert_eq!(raised_json["line"], serde_json::Value::Null);
        assert_eq!(raised_json["state"], "raised");
    }
}
