//! What is wrong with one document's frontmatter, as it stands or as an edit would save it.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use answer_format::whitespace::trim;
use open_folder::DocumentRow;
use serde::{Deserialize, Serialize};
use vault_document::frontmatter::{Frontmatter, LineFault, ReadEntry, Value};
use vault_document::schema::kind_absent_by_contract;
use vault_document::{DuplicateClaims, Issue, ReferenceIndex, Severity, VaultIssues, VaultNote};
use vault_validation::contained_slugs;

use super::problem_counts::{
    JudgedRow, body_issues, claims_to_be_a_concept, folder_index, frontmatter_issues,
    unclosed_issue,
};

/// A reference nothing answers to: the page names each, so it is kept out of the list of codes.
const DANGLING: &str = "dangling-graph-reference";

/// A kind change being edited.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct DocumentDraft {
    pub kind: String,
    pub domain: String,
    /// Where the change would move the document, or null when it stays.
    pub moves_to: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum IssueSeverity {
    Error,
    Warning,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct DocumentIssue {
    /// The code `validate_vault` gives it.
    pub code: &'static str,
    pub severity: IssueSeverity,
}

/// What is wrong with a line of the head, for the page to say in the reader's language.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum HeadFault {
    NoKeyValue,
    ItemWithoutKey,
    IndentedUnderKey,
    UnsafeKey,
    NotAList,
    QuoteNeverCloses,
    QuoteClosesEarly,
    BracketNeverCloses,
    BraceNeverCloses,
    /// The `---` that opens the head has no `---` after it.
    HeadNeverCloses,
}

impl From<LineFault> for HeadFault {
    fn from(fault: LineFault) -> Self {
        match fault {
            LineFault::NoKeyValue => Self::NoKeyValue,
            LineFault::ItemWithoutKey => Self::ItemWithoutKey,
            LineFault::IndentedUnderKey => Self::IndentedUnderKey,
            LineFault::UnsafeKey => Self::UnsafeKey,
            LineFault::NotAList => Self::NotAList,
            LineFault::QuoteNeverCloses => Self::QuoteNeverCloses,
            LineFault::QuoteClosesEarly => Self::QuoteClosesEarly,
            LineFault::BracketNeverCloses => Self::BracketNeverCloses,
            LineFault::BraceNeverCloses => Self::BraceNeverCloses,
        }
    }
}

/// The first line of the head the app could not read.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct UnreadLine {
    /// Counted from the file's first line, which is 1.
    #[cfg_attr(feature = "typescript", ts(type = "number"))]
    pub line: usize,
    pub fault: HeadFault,
}

/// An entry in a list named for a kind whose document is another kind.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct MisfiledReference {
    pub token: String,
    pub key: &'static str,
    pub kind: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct DocumentProblems {
    /// Errors first.
    pub issues: Vec<DocumentIssue>,
    /// References no document of the folder answers to; none for a person's own note.
    pub dangling: Vec<String>,
    pub misfiled: Vec<MisfiledReference>,
    /// Null when every line of the head was read.
    pub unread_line: Option<UnreadLine>,
}

/// The keys whose entries name documents, in the order they are reported.
const REFERENCE_KEYS: [&str; 12] = [
    "domain",
    "domains",
    "capabilities",
    "elements",
    "dependencies",
    "depends_on",
    "relates",
    "relates_to",
    "contains",
    "describes",
    "broader",
    "belongs_to",
];

/// The lists named for a kind, with that kind.
const KIND_LISTS: [(&str, &str); 4] = [
    ("domains", "domain"),
    ("capabilities", "capability"),
    ("elements", "element"),
    ("domain", "domain"),
];

/// Everything the folder's count holds about this one document, so a person who opens it from the
/// count finds each. O(notes + references).
pub(super) fn document_problems(
    notes: &[Arc<DocumentRow>],
    note: &DocumentRow,
    draft: Option<&DocumentDraft>,
) -> DocumentProblems {
    let saved = draft
        .filter(|draft| !draft.kind.is_empty())
        .map(|draft| as_saved(note, draft));
    let frontmatter = saved.as_ref().unwrap_or(&note.frontmatter);
    let folder: Vec<JudgedRow<'_>> = notes.iter().map(|row| JudgedRow::unjudged(row)).collect();
    let index = folder_index(&folder);

    let mut found = frontmatter_issues(frontmatter, &note.diagnostics);
    found.extend(unclosed_issue(note));
    // What the body lacks depends on the kind, so a kind being tried is not told about it yet.
    if frontmatter.text("kind") == note.frontmatter.text("kind") {
        found.extend(body_issues(note));
    }
    let duplicates = DuplicateClaims::of(&folder);
    let whole_folder = VaultIssues::about(&folder, &index, &[&*note.slug], &duplicates);
    let shared = whole_folder.for_slug(&note.slug).iter();
    found.extend(shared.filter(|issue| issue.code != DANGLING).cloned());
    let is_contained = notes.iter().any(|row| {
        let contained = contained_slugs(&row.frontmatter);
        contained.iter().any(|slug| **slug == *note.slug)
    });
    found.retain(|issue| {
        let parent_answers = is_contained && issue.code == "missing-expected-field";
        let contract_answers = issue.code == "missing-kind" && kind_absent_by_contract(&note.slug);
        !(parent_answers || contract_answers)
    });

    let (errors, warnings): (Vec<_>, Vec<_>) = found
        .into_iter()
        .map(|issue| DocumentIssue {
            code: issue.code,
            severity: match issue.severity {
                Severity::Error => IssueSeverity::Error,
                Severity::Warning => IssueSeverity::Warning,
            },
        })
        .partition(|issue| issue.severity == IssueSeverity::Error);
    let mut problems = DocumentProblems {
        issues: errors.into_iter().chain(warnings).collect(),
        dangling: Vec::new(),
        misfiled: Vec::new(),
        unread_line: unread_line(note),
    };
    if claims_to_be_a_concept(&note.frontmatter) {
        problems.dangling = dangling_references(&note.frontmatter, &index);
    }
    if states_a_kind(&note.frontmatter) {
        problems.misfiled = misfiled_references(notes, &note.frontmatter);
    }
    problems
}

fn unread_line(note: &DocumentRow) -> Option<UnreadLine> {
    if note.frontmatter_unclosed.is_some() {
        return Some(UnreadLine {
            line: 1,
            fault: HeadFault::HeadNeverCloses,
        });
    }
    let first = note.diagnostics.iter().min_by_key(|found| found.line)?;
    Some(UnreadLine {
        line: first.line,
        fault: first.fault.into(),
    })
}

fn written(key: &str, value: Value) -> ReadEntry {
    ReadEntry {
        key: key.to_string(),
        first_line: 0,
        line_count: 1,
        owned_line_count: 1,
        value: Some(value),
    }
}

/// The frontmatter the edit would write. `slug:` follows a move only where it states the address,
/// as the rename writes it.
fn as_saved(note: &DocumentRow, draft: &DocumentDraft) -> Frontmatter {
    let mut entries: Vec<ReadEntry> = note
        .frontmatter
        .iter()
        .map(|(key, value)| written(key.as_str(), value.clone()))
        .collect();
    entries.push(written("kind", Value::Text(draft.kind.clone())));
    entries.push(written("domain", Value::Text(draft.domain.clone())));
    if let Some(target) = &draft.moves_to
        && note.frontmatter.text("slug") == Some(&*note.slug)
    {
        entries.push(written("slug", Value::Text(target.clone())));
    }
    Frontmatter::from_entries(entries)
}

fn states_a_kind(frontmatter: &Frontmatter) -> bool {
    match frontmatter.get("kind") {
        Some(Value::Text(kind)) => !trim(kind).is_empty(),
        Some(Value::Number(_) | Value::Bool(_)) => true,
        Some(Value::List(kinds)) => !kinds.is_empty(),
        Some(Value::Map(_)) | None => false,
    }
}

/// The entries of `key` as written, trimmed.
fn references<'f>(frontmatter: &'f Frontmatter, key: &str) -> impl Iterator<Item = &'f str> {
    let names = match frontmatter.get(key) {
        Some(Value::Text(name)) => std::slice::from_ref(name),
        Some(Value::List(names)) => names.as_slice(),
        _ => &[],
    };
    names
        .iter()
        .map(|name| trim(name))
        .filter(|name| !name.is_empty())
}

/// Each name once, in the order it is first written.
fn dangling_references(frontmatter: &Frontmatter, index: &ReferenceIndex<'_>) -> Vec<String> {
    let mut named = HashSet::new();
    REFERENCE_KEYS
        .iter()
        .flat_map(|key| references(frontmatter, key).map(move |name| (*key, name)))
        .filter(|(key, name)| !(index.resolves(name) || *key == "elements" && is_evidence(name)))
        .filter(|(_, name)| named.insert(*name))
        .map(|(_, name)| name.to_string())
        .collect()
}

/// Whether an entry under `elements:` is a place in code, which names no document: what the
/// folder's own check passes over in a folder that holds nothing else.
fn is_evidence(entry: &str) -> bool {
    let alone = Frontmatter::from_entries(vec![written(
        "elements",
        Value::List(vec![entry.to_string()]),
    )]);
    let nothing: ReferenceIndex<'_> = ReferenceIndex::of_names(std::iter::empty());
    let found = VaultIssues::find(&[JudgedFrontmatter(&alone)], &nothing, false);
    found.for_slug("").is_empty()
}

struct JudgedFrontmatter<'f>(&'f Frontmatter);

impl VaultNote for JudgedFrontmatter<'_> {
    fn slug(&self) -> &'static str {
        ""
    }

    fn frontmatter(&self) -> &Frontmatter {
        self.0
    }

    fn issues(&self) -> &[Issue] {
        &[]
    }
}

/// Entries that resolve, so nothing else reports them, while the map counts them by their list.
fn misfiled_references(
    notes: &[Arc<DocumentRow>],
    frontmatter: &Frontmatter,
) -> Vec<MisfiledReference> {
    let entries = || {
        KIND_LISTS.iter().flat_map(|(key, expected)| {
            references(frontmatter, key).map(move |name| (*key, *expected, name))
        })
    };
    let named: HashSet<&str> = entries().map(|(_, _, name)| name).collect();
    let targets = documents_named(notes, &named);
    let mut listed = HashSet::new();
    entries()
        .filter_map(|(key, expected, name)| {
            let kind = trim(targets.get(name)?.frontmatter.text("kind")?);
            let is_misfiled = !kind.is_empty() && kind != expected && listed.insert((key, name));
            is_misfiled.then(|| MisfiledReference {
                token: name.to_string(),
                key,
                kind: kind.to_string(),
            })
        })
        .collect()
}

/// The document each name opens from the page: the one whose slug it is, else the first that
/// declares it, else the first whose slug ends in it.
fn documents_named<'n>(
    notes: &'n [Arc<DocumentRow>],
    named: &HashSet<&str>,
) -> HashMap<&'n str, &'n DocumentRow> {
    let mut found: HashMap<&str, (u8, &DocumentRow)> = HashMap::with_capacity(named.len());
    for note in notes {
        let slug = &*note.slug;
        let declared = note.frontmatter.text("slug").map_or_default(trim);
        let tail = slug.rsplit('/').next().unwrap_or(slug);
        for (rank, name) in [(0, slug), (1, declared), (2, tail)] {
            if named.contains(name) && found.get(name).is_none_or(|(best, _)| rank < *best) {
                found.insert(name, (rank, note));
            }
        }
    }
    found
        .into_iter()
        .map(|(name, (_, note))| (name, note))
        .collect()
}
