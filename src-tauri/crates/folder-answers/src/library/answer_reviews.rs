//! When a saved answer asks to be looked at again: a source or a page it cites is not what it was,
//! or a source that came or changed since is about its question.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;

use answer_format::iso_time::parse_iso;
use answer_format::whitespace::trim;
use open_folder::{DocumentRow, SourceFileRow};
use serde::Serialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;
use vault_document::frontmatter::{Frontmatter, Value};

use super::page_checks::PageChecks;
use super::pages::{LibraryPage, WikiNotes, is_answer, paths_under, sha256s_under};
use super::source_words::{Doubted, SourceWords};
use super::sources::{Bytes, Measurements};

/// An answer's file is written within this long of the moment it records. A file whose time is
/// further from it came with a copy of the folder, which gives every file a new one.
const SAVED_WITHIN_MS: i64 = 10_000;
/// In such a copy no time tells what the answer knew, and its files may differ by this much. Only
/// there may a change this soon after the copy go unseen.
const COPIED_TOGETHER_MS: i64 = 60_000;

/// What moved since a current answer was written, of what it stands on. At least one list holds
/// something.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct AnswerReview {
    pub slug: Arc<str>,
    /// Sources whose text is another one now: those it cites, and those about its question.
    pub changed: Vec<Arc<str>>,
    /// Sources it cites that are gone.
    pub missing: Vec<Arc<str>>,
    /// Wiki pages it links that were written again.
    pub pages: Vec<Arc<str>>,
    /// Sources that came since and are about its question, or that words cannot judge.
    pub arrived: Vec<Arc<str>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct AnswerReviews {
    /// In the folder's order, of the answers that ask for one.
    pub reviews: Vec<AnswerReview>,
    /// Some sources are still to be read; asking again reads more of them, and until then an answer
    /// they may be about is not named for them.
    pub is_reading: bool,
}

/// What the reviews are worked out from.
pub(super) struct Reviewed<'a> {
    pub root: &'a Path,
    pub notes: &'a [Arc<DocumentRow>],
    pub files: &'a [Arc<SourceFileRow>],
    pub wiki: &'a WikiNotes,
    pub measured: &'a Measurements,
    pub checks: &'a PageChecks,
}

/// Reads some of the sources that may be about a saved question, then says what is known.
/// O(answers × sources) looks, and O(bytes) of the sources read now.
pub(super) fn answer_reviews(given: &Reviewed<'_>, words: &mut SourceWords) -> AnswerReviews {
    let files: HashMap<&str, &SourceFileRow> = given
        .files
        .iter()
        .map(|file| (&*file.path, &**file))
        .collect();
    let pages: HashMap<&str, &LibraryPage> = given
        .wiki
        .pages
        .iter()
        .map(|page| (&*page.slug, page))
        .collect();
    let folder = Folder {
        given,
        files,
        pages,
    };
    let mut found = Vec::new();
    for note in given.notes.iter().filter(|note| is_answer(&note.slug)) {
        let Some(page) = folder.pages.get(&*note.slug) else {
            continue;
        };
        if page.is_listed() {
            found.push(folder.review(note, page));
        }
    }
    let doubted: Vec<Doubted> = found
        .iter()
        .map(|found| Doubted {
            question: Arc::clone(&found.question),
            cited: found.cited.clone(),
            sources: found.came.iter().chain(&found.moved).cloned().collect(),
        })
        .filter(|doubted| !doubted.sources.is_empty())
        .collect();
    let is_reading = words.read_more(given.root, given.files, &doubted);
    let reviews = found.into_iter().map(|found| {
        let mut review = found.review;
        let about = |sources: Vec<Arc<str>>| {
            if is_reading || sources.is_empty() {
                return Vec::new();
            }
            words.about(&Doubted {
                question: Arc::clone(&found.question),
                cited: found.cited.clone(),
                sources,
            })
        };
        review.arrived = about(found.came);
        review.changed.extend(about(found.moved));
        review
    });
    AnswerReviews {
        reviews: reviews.filter(AnswerReview::is_asked).collect(),
        is_reading,
    }
}

impl AnswerReview {
    fn is_asked(&self) -> bool {
        [&self.changed, &self.missing, &self.pages, &self.arrived]
            .into_iter()
            .any(|moved| !moved.is_empty())
    }
}

/// What the frontmatter alone says of one answer, and the sources that may be about its question.
struct Found {
    review: AnswerReview,
    question: Arc<str>,
    cited: Vec<Arc<str>>,
    came: Vec<Arc<str>>,
    moved: Vec<Arc<str>>,
}

struct Folder<'a> {
    given: &'a Reviewed<'a>,
    files: HashMap<&'a str, &'a SourceFileRow>,
    pages: HashMap<&'a str, &'a LibraryPage>,
}

impl Folder<'_> {
    fn review(&self, note: &DocumentRow, page: &LibraryPage) -> Found {
        let written = Written::of(note, page);
        let mut review = AnswerReview {
            slug: Arc::clone(&note.slug),
            pages: self.rewritten_pages(&note.slug, &written),
            ..AnswerReview::default()
        };
        let cited: HashSet<&str> = page.source_paths.iter().map(|path| &**path).collect();
        for path in &page.source_paths {
            match self.files.get(&**path) {
                None => review.missing.push(Arc::clone(path)),
                Some(file) if self.is_another(file, &note.frontmatter, &written) => {
                    review.changed.push(Arc::clone(path));
                }
                Some(_) => {}
            }
        }
        let mut found = Found {
            review,
            question: question_of(note),
            cited: page.source_paths.clone(),
            came: Vec::new(),
            moved: Vec::new(),
        };
        let scope_key = "answer_scope_sources";
        let scope: Option<HashSet<Arc<str>>> = note.frontmatter.get(scope_key).map(|_| {
            paths_under(&note.frontmatter, scope_key)
                .into_iter()
                .collect()
        });
        for file in self.given.files {
            if cited.contains(&*file.path) {
                continue;
            }
            if scope
                .as_ref()
                .is_some_and(|scope| !scope.contains(&file.path))
            {
                found.came.push(Arc::clone(&file.path));
            } else if written.is_before(file.mtime) && !self.is_known_same(file, &written) {
                found.moved.push(Arc::clone(&file.path));
            }
        }
        found
    }

    /// The cited file is not the one the answer observed. Without a hash of both, its time says so.
    fn is_another(
        &self,
        file: &SourceFileRow,
        frontmatter: &Frontmatter,
        written: &Written,
    ) -> bool {
        let hash_under = |key: &str| sha256s_under(frontmatter, key).remove(&*file.path);
        let observed = hash_under("answer_source_observations");
        match (observed, self.given.measured.bytes_of(file)) {
            (_, Bytes::Unreadable) => true,
            (Some(observed), Bytes::Hashed(now)) => {
                *observed != *now && hash_under("source_hash").as_deref() != Some(now)
            }
            // Told with the next question.
            (Some(_), Bytes::Unmeasured) => false,
            (None, _) => written.is_before(file.mtime),
        }
    }

    /// A page written before the answer recorded the bytes the file still has, or is still to be
    /// compared with them: a copied folder gives every file a new time.
    fn is_known_same(&self, file: &SourceFileRow, written: &Written) -> bool {
        let cited = self.given.wiki.citations.get(&file.path);
        let mut recorded = cited.into_iter().flatten().filter(|citation| {
            citation.hash.is_some()
                && self
                    .pages
                    .get(&*citation.slug)
                    .and_then(|page| recorded_ms(page.compiled_at.as_deref()))
                    .is_some_and(|compiled| compiled <= written.at_ms)
        });
        match self.given.measured.bytes_of(file) {
            Bytes::Hashed(now) => recorded.any(|citation| citation.hash.as_deref() == Some(now)),
            Bytes::Unmeasured => recorded.next().is_some(),
            Bytes::Unreadable => false,
        }
    }

    /// The wiki pages the answer links, other than answers, that record a later writing than it or
    /// whose file is newer than its own. None until its text is read.
    fn rewritten_pages(&self, slug: &str, written: &Written) -> Vec<Arc<str>> {
        let mut pages: Vec<Arc<str>> = Vec::new();
        for target in self.given.checks.links_of(slug) {
            let Some(page) = self.pages.get(target) else {
                continue;
            };
            let is_later =
                recorded_ms(page.compiled_at.as_deref()).is_some_and(|at| at > written.at_ms);
            if !is_answer(&page.slug)
                && !page.is_furniture
                && (is_later || written.is_before(page.mtime))
                && !pages.contains(&page.slug)
            {
                pages.push(Arc::clone(&page.slug));
            }
        }
        pages
    }
}

/// When an answer was written.
struct Written {
    /// By what it records: the moment it knew its sources.
    at_ms: i64,
    /// The last file time that may be from before it.
    known_until_ms: i64,
}

impl Written {
    fn of(note: &DocumentRow, page: &LibraryPage) -> Self {
        let saved = recorded_ms(page.compiled_at.as_deref());
        let observed = recorded_ms(note.frontmatter.text("answer_observed_at")).or(saved);
        let is_own_time =
            saved.is_some_and(|saved| note.mtime.saturating_sub(saved).abs() <= SAVED_WITHIN_MS);
        Self {
            at_ms: observed.unwrap_or(note.mtime),
            known_until_ms: match observed {
                Some(observed) if is_own_time => observed,
                _ => note.mtime.saturating_add(COPIED_TOGETHER_MS),
            },
        }
    }

    fn is_before(&self, mtime: i64) -> bool {
        mtime > self.known_until_ms
    }
}

fn recorded_ms(text: Option<&str>) -> Option<i64> {
    parse_iso(trim(text?))
}

/// What was asked: its `answer_question`, or the title an older answer has it as.
fn question_of(note: &DocumentRow) -> Arc<str> {
    match note.frontmatter.get("answer_question") {
        Some(Value::Text(question)) if !trim(question).is_empty() => trim(question).into(),
        _ => Arc::clone(&note.title),
    }
}
