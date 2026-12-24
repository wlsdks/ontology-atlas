//! What the frontmatter of the wiki pages says: each page's own facts and which sources it cites.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use answer_format::utf16;
use answer_format::whitespace::trim;
use folder_views::NameOrder;
use open_folder::DocumentRow;
use serde::Serialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;
use vault_document::frontmatter::{Frontmatter, Scalar, Value};
use wiki_pages::{
    ConceptEntry, ConceptIndex, Named as NamedConcept, WIKI_DIR, is_wiki_furniture_slug,
    recorded_path,
};

use super::answers::{AnswerStanding, standings};
use super::changes::Named;
use super::page_checks::PageVerdict;
use super::reader::LibraryReader;

const SHA256_HEX_LENGTH: usize = 64;

/// A page under `wiki/`. A `kind:` there is a misfiled concept, which stays on the map instead.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct LibraryPage {
    pub slug: Arc<str>,
    pub title: Arc<str>,
    /// The sources it cites, in its own order.
    pub source_paths: Vec<Arc<str>>,
    pub created_by: Option<Box<str>>,
    pub compiled_at: Option<Box<str>>,
    /// The summary it records, else its description or its first paragraph; a saved answer's is the
    /// line it opens with, once the page is read.
    pub summary: Arc<str>,
    pub tags: Vec<Arc<str>>,
    /// `_template.md`, `_log.md`: part of the folder, listed and judged nowhere.
    pub is_furniture: bool,
    /// The concepts its `describes:` names that exist, by slug.
    pub describes: Vec<Arc<str>>,
    /// What judging its text found; `null` while it is not read.
    pub verdict: Option<PageVerdict>,
    /// Where a saved answer stands among the answers to its question.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub answer: Option<Box<AnswerStanding>>,
    /// Of the version it was read from, whole milliseconds since 1970.
    #[cfg_attr(feature = "typescript", ts(type = "number"))]
    pub mtime: i64,
}

impl LibraryPage {
    /// Whether the folder's lists show it and its text is held to the contract as they stand:
    /// neither furniture nor an answer another one replaced.
    pub(super) fn is_listed(&self) -> bool {
        !self.is_furniture && !self.is_replaced()
    }

    fn is_replaced(&self) -> bool {
        self.answer
            .as_ref()
            .is_some_and(|answer| answer.replaced_by.is_some())
    }
}

impl Named for LibraryPage {
    fn name(&self) -> &str {
        &self.slug
    }
}

/// One page's claim to have been written from one source.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Citation {
    pub slug: Arc<str>,
    pub title: Arc<str>,
    /// The page is about this source: its `sources:` begins with it.
    pub is_subject: bool,
    /// A saved answer, which its own review revises.
    pub is_answer: bool,
    /// The hash it recorded of the source, in lower case; `unmeasured`, as a saved answer starts,
    /// is none.
    pub hash: Option<Box<str>>,
    /// It read only part of the source.
    pub is_truncated: bool,
    /// The reader's day of its `compiled_at`.
    pub compiled_day: Option<i32>,
}

/// What the notes of one revision say of the wiki.
#[derive(Debug)]
pub(super) struct WikiNotes {
    /// Every page, in the folder's order; none is judged yet.
    pub pages: Vec<LibraryPage>,
    /// Per source path, of every page but the answers another one replaced.
    pub citations: HashMap<Arc<str>, Vec<Citation>>,
    /// Sources a saved answer observed, which its review needs the hash of.
    pub observed: HashSet<String>,
}

/// Saved answers are revised through their own review, never by writing pages again.
pub(super) fn is_answer(slug: &str) -> bool {
    slug.strip_prefix(WIKI_DIR)
        .is_some_and(|rest| rest.starts_with("/answers/"))
}

pub(super) fn is_wiki_page(note: &DocumentRow) -> bool {
    note.slug
        .strip_prefix(WIKI_DIR)
        .is_some_and(|rest| rest.starts_with('/'))
        && note
            .frontmatter
            .text("kind")
            .is_none_or(|kind| trim(kind).is_empty())
}

impl WikiNotes {
    /// O(notes), and O(citations and concepts) of the pages among them.
    pub fn of(notes: &[Arc<DocumentRow>], reader: &LibraryReader) -> Self {
        let mut wiki = Self {
            pages: Vec::new(),
            citations: HashMap::new(),
            observed: HashSet::new(),
        };
        // Pages written in one run share one `compiled_at`.
        let mut days: HashMap<Box<str>, Option<i32>> = HashMap::new();
        let mut concepts = None;
        let mut answers = Vec::new();
        for note in notes {
            let observed = sha256s_under(&note.frontmatter, "answer_source_observations");
            wiki.observed.extend(observed.into_keys());
            if !is_wiki_page(note) {
                continue;
            }
            let mut page = page_of(note);
            if let Some(described) = note.frontmatter.list("describes") {
                let concepts = concepts.get_or_insert_with(|| concept_index(notes));
                page.describes = described
                    .iter()
                    .filter_map(|entry| match concepts.resolve(entry) {
                        NamedConcept::Concept(slug) => Some(slug.into()),
                        _ => None,
                    })
                    .collect();
            }
            let hashes = sha256s_under(&note.frontmatter, "source_hash");
            let truncated = paths_under(&note.frontmatter, "sources_truncated");
            let compiled_day = page.compiled_at.as_ref().and_then(|recorded| {
                *days
                    .entry(recorded.clone())
                    .or_insert_with(|| reader.recorded_day(recorded))
            });
            let is_answer = is_answer(&note.slug);
            for (at, path) in page.source_paths.iter().enumerate() {
                let citation = Citation {
                    slug: Arc::clone(&note.slug),
                    title: Arc::clone(&note.title),
                    is_subject: at == 0,
                    is_answer,
                    hash: hashes.get(&**path).cloned(),
                    is_truncated: truncated.contains(path),
                    compiled_day,
                };
                wiki.citations
                    .entry(Arc::clone(path))
                    .or_default()
                    .push(citation);
            }
            if is_answer {
                answers.push((wiki.pages.len(), &**note));
            }
            wiki.pages.push(page);
        }
        wiki.place(&answers);
        wiki
    }

    /// Tells the current answers from those they replaced, each given as its place and its note.
    fn place(&mut self, answers: &[(usize, &DocumentRow)]) {
        let of_pages = answers
            .iter()
            .filter_map(|&(at, note)| Some((note, self.pages.get(at)?)));
        let mut standings = standings(of_pages);
        let mut replaced = HashSet::new();
        for &(at, _) in answers {
            let Some(page) = self.pages.get_mut(at) else {
                continue;
            };
            page.answer = standings.remove(&page.slug).map(Box::new);
            if page.is_replaced() {
                replaced.insert(Arc::clone(&page.slug));
            }
        }
        if !replaced.is_empty() {
            for cited in self.citations.values_mut() {
                cited.retain(|citation| !replaced.contains(&citation.slug));
            }
        }
    }
}

/// What a `describes:` entry may name, among every note of the folder.
pub(super) fn concept_index(notes: &[Arc<DocumentRow>]) -> ConceptIndex<'_> {
    ConceptIndex::new(notes.iter().map(|note| ConceptEntry {
        slug: &note.slug,
        kind: note.frontmatter.text("kind"),
        alias: note.frontmatter.text("slug"),
    }))
}

fn page_of(note: &DocumentRow) -> LibraryPage {
    // Older saved answers record a fixed English line as their summary.
    let recorded = if is_answer(&note.slug) {
        None
    } else {
        text_under(&note.frontmatter, "summary").map(Arc::from)
    };
    let summary = [
        recorded,
        note.description.clone(),
        note.definition_preview.clone(),
    ]
    .into_iter()
    .flatten()
    .find(|text| !text.is_empty())
    .unwrap_or_default();
    LibraryPage {
        slug: Arc::clone(&note.slug),
        title: Arc::clone(&note.title),
        source_paths: paths_under(&note.frontmatter, "sources"),
        created_by: text_under(&note.frontmatter, "created_by"),
        compiled_at: text_under(&note.frontmatter, "compiled_at"),
        summary,
        tags: note.tags.clone(),
        is_furniture: is_wiki_furniture_slug(&note.slug),
        describes: Vec::new(),
        verdict: None,
        answer: None,
        mtime: note.mtime,
    }
}

fn text_under(frontmatter: &Frontmatter, key: &str) -> Option<Box<str>> {
    frontmatter
        .text(key)
        .map(trim)
        .filter(|text| !text.is_empty())
        .map(Into::into)
}

/// A single value is the commonest edit by hand, so it counts as one path.
pub(super) fn paths_under(frontmatter: &Frontmatter, key: &str) -> Vec<Arc<str>> {
    let path = |text: &str| -> Option<Arc<str>> {
        let path = recorded_path(text);
        (!path.is_empty()).then(|| path.into())
    };
    match frontmatter.get(key) {
        Some(Value::List(items)) => items.iter().filter_map(|item| path(item)).collect(),
        Some(Value::Text(text)) => path(text).into_iter().collect(),
        _ => Vec::new(),
    }
}

fn is_sha256(hash: &str) -> bool {
    hash.len() == SHA256_HEX_LENGTH && hash.bytes().all(|byte| byte.is_ascii_hexdigit())
}

/// The hashes recorded under `key`, in lower case, by path; `unmeasured` is none.
pub(super) fn sha256s_under(frontmatter: &Frontmatter, key: &str) -> HashMap<String, Box<str>> {
    let Some(Value::Map(hashes)) = frontmatter.get(key) else {
        return HashMap::new();
    };
    let recorded = hashes.iter().filter_map(|(path, hash)| {
        let Scalar::Text(hash) = hash else {
            return None;
        };
        let hash = trim(hash);
        is_sha256(hash).then(|| (recorded_path(path), hash.to_lowercase().into()))
    });
    recorded.collect()
}

/// The page that records the latest `compiled_at` as text, then the first by slug, so a folder
/// written by hand still gets one answer.
pub(super) fn newest<'a>(
    pages: impl Iterator<Item = &'a Arc<LibraryPage>>,
    names: NameOrder,
) -> Option<Arc<str>> {
    let newest = pages
        .filter(|page| !page.is_furniture)
        .reduce(|newest, page| {
            let recorded = |page: &LibraryPage| page.compiled_at.clone().unwrap_or_default();
            let later = utf16::compare(&recorded(page), &recorded(newest))
                .then_with(|| names.compare(&newest.slug, &page.slug));
            if later.is_gt() { page } else { newest }
        });
    newest.map(|page| Arc::clone(&page.slug))
}
