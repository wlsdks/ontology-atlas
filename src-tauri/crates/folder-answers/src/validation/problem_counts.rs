//! How many problems the folder has, by the count an agent reads in `list_concepts`
//! (`vault_document::count_vault_issues`), made from the rows alone. One thing differs: a person's
//! own note, which claims to be no concept, is not counted for lacking what a concept needs.

use std::borrow::Cow;
use std::sync::Arc;

use answer_format::whitespace::trim;
use open_folder::DocumentRow;
use serde::Serialize;
use vault_document::frontmatter::Frontmatter;
use vault_document::{
    Issue, Names, ReferenceIndex, Severity, VaultIssues, VaultNote, count_vault_issues,
    validate_frontmatter,
};

/// Where a document that names no kind still claims to be a concept.
const CONCEPT_KEYS: [&str; 6] = [
    "domain",
    "domains",
    "capabilities",
    "elements",
    "relates",
    "dependencies",
];

/// How many of the documents with an error are named; the count beside them says the whole.
pub const DOCUMENTS_WITH_ERRORS_MAX: usize = 20;

/// A document to open, by the address and the name a person knows it by.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct DocumentWithError {
    pub slug: Arc<str>,
    /// Absent when the document writes no title of its own.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub title: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ProblemCounts {
    pub errors: u32,
    pub warnings: u32,
    /// The documents with at least one error.
    pub documents_with_errors: u32,
    /// The first of them, in the folder's order.
    pub with_errors: Vec<DocumentWithError>,
}

/// Whether a document says it is a concept: it states a kind, even an empty one, or carries a key
/// only a concept has. Anything else is a person's own note, which lacks nothing a concept needs.
pub(super) fn claims_to_be_a_concept(frontmatter: &Frontmatter) -> bool {
    frontmatter.contains_key("kind")
        || (CONCEPT_KEYS.iter().any(|key| frontmatter.contains_key(key))
            && frontmatter.text("architecture_schema") != Some("architecture-profile/v1"))
}

/// What a document's frontmatter says wrong of itself. A person's own note answers only for lines
/// that could not be read, which are broken whatever the note is.
pub(super) fn frontmatter_issues(
    frontmatter: &Frontmatter,
    diagnostics: &[vault_document::frontmatter::Diagnostic],
) -> Vec<Issue> {
    let mut issues = validate_frontmatter(frontmatter, diagnostics, None);
    if !claims_to_be_a_concept(frontmatter) {
        // The unread lines come first, one finding each.
        issues.truncate(diagnostics.len());
    }
    issues
}

/// A block no line closes, which is broken whatever the note is: none of its keys was read, so
/// [`frontmatter_issues`] finds nothing to say of it.
pub(super) fn unclosed_issue(row: &DocumentRow) -> Option<Issue> {
    row.frontmatter_unclosed
        .map(|_| Issue::error("unclosed-frontmatter", ""))
}

/// Bytes no one can read as text, which are broken whatever the note is: a concept written in another
/// encoding has no kind left to say that it is one.
pub(super) fn not_utf8_issue(row: &DocumentRow) -> Option<Issue> {
    row.not_utf8.map(|_| Issue::error("not-utf8", ""))
}

/// What the body leaves unsaid, as the row holds it. Where the document sits is left to
/// [`frontmatter_issues`], which judges it by the slug the document declares, as the count does.
pub(super) fn body_issues(row: &DocumentRow) -> impl Iterator<Item = Issue> + '_ {
    let codes = row.meaning_findings.iter().flatten();
    codes
        .filter(|code| **code != "slug-outside-kind-folder")
        .map(|code| Issue::warning(code, ""))
}

/// A held row as the folder's checks read it.
pub(super) struct JudgedRow<'r> {
    row: &'r DocumentRow,
    issues: Vec<Issue>,
}

impl<'r> JudgedRow<'r> {
    fn judged(row: &'r DocumentRow) -> Self {
        let mut issues = frontmatter_issues(&row.frontmatter, &row.diagnostics);
        issues.extend(unclosed_issue(row));
        issues.extend(not_utf8_issue(row));
        issues.extend(body_issues(row));
        Self { row, issues }
    }

    /// For the checks that read what documents claim and name, not what each says of itself.
    pub(super) fn unjudged(row: &'r DocumentRow) -> Self {
        Self {
            row,
            issues: Vec::new(),
        }
    }
}

impl VaultNote for JudgedRow<'_> {
    fn slug(&self) -> &str {
        &self.row.slug
    }

    fn frontmatter(&self) -> &Frontmatter {
        &self.row.frontmatter
    }

    fn issues(&self) -> &[Issue] {
        &self.issues
    }
}

/// Every name a reference may give a document of the folder.
pub(super) fn folder_index<'r>(notes: &'r [JudgedRow<'_>]) -> ReferenceIndex<'r> {
    ReferenceIndex::of_names(notes.iter().map(|note| Names {
        slug: Cow::Borrowed(note.slug()),
        declared: note.frontmatter().text("slug").map(Cow::Borrowed),
        target: note.slug(),
    }))
}

/// O(notes + relations); reads no file.
pub(super) fn problem_counts(notes: &[Arc<DocumentRow>]) -> ProblemCounts {
    let judged: Vec<JudgedRow<'_>> = notes.iter().map(|row| JudgedRow::judged(row)).collect();
    let index = folder_index(&judged);
    let counted = count_vault_issues(&judged, &index);
    // A person's own note may name what it likes: only a concept's reference is one that dangles.
    let own_notes: Vec<JudgedRow<'_>> = notes
        .iter()
        .filter(|row| !claims_to_be_a_concept(&row.frontmatter))
        .map(|row| JudgedRow::unjudged(row))
        .collect();
    let forgiven = VaultIssues::find(&own_notes, &index, false).into_by_slug();
    let forgiven = forgiven.values().flatten();
    let forgiven = forgiven.filter(|issue| issue.severity == Severity::Warning);
    let whole = |count: usize| u32::try_from(count).unwrap_or(u32::MAX);
    ProblemCounts {
        errors: whole(counted.errors),
        warnings: whole(counted.warnings.saturating_sub(forgiven.count())),
        documents_with_errors: whole(counted.slugs_with_errors),
        with_errors: if counted.slugs_with_errors == 0 {
            Vec::new()
        } else {
            documents_with_errors(&judged, &index)
        },
    }
}

/// What each document says wrong of itself, and the claims two of them share. The exceptions the
/// count makes are warnings, so none of them bears on this.
fn documents_with_errors(
    judged: &[JudgedRow<'_>],
    index: &ReferenceIndex<'_>,
) -> Vec<DocumentWithError> {
    let shared = VaultIssues::find(judged, index, false);
    judged
        .iter()
        .filter(|note| {
            let own = note.issues().iter();
            own.chain(shared.for_slug(note.slug()))
                .any(|issue| issue.severity == Severity::Error)
        })
        .take(DOCUMENTS_WITH_ERRORS_MAX)
        .map(|note| DocumentWithError {
            slug: note.row.slug.clone(),
            title: note
                .frontmatter()
                .text("title")
                .map(|title| trim(title).to_string())
                .filter(|title| !title.is_empty()),
        })
        .collect()
}
