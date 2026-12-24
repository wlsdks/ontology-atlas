//! What became of each file under `sources/`: which pages were written from it, and whether the
//! file is still the one they were written from.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use answer_format::utf16;
use folder_views::{NameOrder, SourceGroupKey, SourceState, WriteUpLink};
use open_folder::SourceFileRow;
use serde::{Deserialize, Serialize};
#[cfg(feature = "typescript")]
use ts_rs::TS;

use super::changes::Named;
use super::pages::{Citation, WikiNotes};
use super::runs::FinishedRuns;

/// Whether a source has its page: one about it, or, once a finished run named the source, one that
/// cites it. A saved answer is never such a page.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "kebab-case")]
pub enum SourceCompileState {
    /// No page was written from it.
    NotCompiled,
    /// Its page was written from all of the file as it is now, and no page from an older one.
    Compiled,
    /// The same, but only part of the file was read.
    Partial,
    /// The file changed after a page was written from it, or its page did not record what it read.
    Stale,
    /// A page recorded a hash, and the file is not measured yet.
    Checking,
    /// The file could not be opened to measure it, or two files have its name, so it is never
    /// provably compiled.
    Unreadable,
}

impl From<SourceCompileState> for SourceState {
    fn from(state: SourceCompileState) -> Self {
        match state {
            SourceCompileState::NotCompiled => Self::NotCompiled,
            SourceCompileState::Compiled => Self::Compiled,
            SourceCompileState::Partial => Self::Partial,
            SourceCompileState::Stale => Self::Stale,
            SourceCompileState::Checking => Self::Checking,
            SourceCompileState::Unreadable => Self::Unreadable,
        }
    }
}

/// How a page stands to one source it cites.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "lowercase")]
pub enum WriteUpFreshness {
    Current,
    /// Current, and only part of the source was read.
    Partial,
    Behind,
    /// The file is not measured, perhaps for good, or a saved answer recorded no hash, so nothing is
    /// claimed.
    Unchecked,
}

/// A page written from a source.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct LibraryWriteUp {
    pub slug: Arc<str>,
    pub title: Arc<str>,
    pub freshness: WriteUpFreshness,
    /// It is `behind` because it recorded no hash, so no change of the file is claimed.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    #[cfg_attr(feature = "typescript", ts(optional, as = "Option<bool>"))]
    pub unhashed: bool,
}

/// What became of one file under `sources/`. Its name, format, size and time are the folder's own
/// row of it, so they are not sent again; a list left out is empty.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct LibrarySource {
    pub path: Arc<str>,
    pub state: SourceCompileState,
    /// The table row it counts in by folder: `root` or `folder:<name>`.
    pub folder: Arc<str>,
    /// No bytes and no page: there is nothing to write one from.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    #[cfg_attr(feature = "typescript", ts(optional, as = "Option<bool>"))]
    pub is_blank: bool,
    /// The write button acts on it.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    #[cfg_attr(feature = "typescript", ts(optional, as = "Option<bool>"))]
    pub needs_compile: bool,
    /// The slugs of the pages that cite it, whether or not one is about it.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript", ts(optional, as = "Option<Vec<Arc<str>>>"))]
    pub cited_by: Vec<Arc<str>>,
    /// The page about it, the newest of several; a page that only cites it is not one.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub page: Option<Arc<str>>,
    /// The pages to write again because the file is not the one they recorded; saved answers are
    /// reviewed elsewhere.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript", ts(optional, as = "Option<Vec<Arc<str>>>"))]
    pub review_pages: Vec<Arc<str>>,
    /// Of a compiled source, the reader's day its first page was written, in days since 1970-01-01.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub compiled_day: Option<i32>,
    /// Its pages, by slug.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(
        feature = "typescript",
        ts(optional, as = "Option<Vec<LibraryWriteUp>>")
    )]
    pub write_ups: Vec<LibraryWriteUp>,
}

impl Named for LibrarySource {
    fn name(&self) -> &str {
        &self.path
    }
}

/// What hashing one file came to, for the version of it that was read.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MeasuredSource {
    pub path: String,
    #[cfg_attr(feature = "typescript", ts(type = "number"))]
    pub mtime: i64,
    /// `null` when the file could not be opened.
    pub sha256: Option<String>,
}

/// Every measurement the page told of, by path. One of an older version of a file says nothing.
#[derive(Debug, Default)]
pub(super) struct Measurements(HashMap<Box<str>, (i64, Option<Box<str>>)>);

/// What is known of the bytes of a file as it is now.
#[derive(Debug, Clone, Copy)]
pub(super) enum Bytes<'a> {
    Unmeasured,
    Unreadable,
    Hashed(&'a str),
}

impl<'a> Bytes<'a> {
    fn hash(self) -> Option<&'a str> {
        match self {
            Self::Hashed(hash) => Some(hash),
            _ => None,
        }
    }
}

impl Measurements {
    pub fn add(&mut self, measured: Vec<MeasuredSource>) {
        for MeasuredSource {
            path,
            mtime,
            sha256,
        } in measured
        {
            let hash = sha256.map(|hash| hash.to_lowercase().into());
            self.0.insert(path.into(), (mtime, hash));
        }
    }

    /// Forgets what is not of `files` as they are now.
    pub fn keep_only(&mut self, files: &[Arc<SourceFileRow>]) {
        let held: HashMap<&str, i64> = files.iter().map(|file| (&*file.path, file.mtime)).collect();
        self.0
            .retain(|path, (mtime, _)| held.get(&**path) == Some(mtime));
    }

    pub fn bytes_of(&self, file: &SourceFileRow) -> Bytes<'_> {
        match self.0.get(&*file.path) {
            Some((mtime, hash)) if *mtime == file.mtime => {
                hash.as_deref().map_or(Bytes::Unreadable, Bytes::Hashed)
            }
            _ => Bytes::Unmeasured,
        }
    }
}

/// The folder's sources as the Library draws them.
#[derive(Debug)]
pub(super) struct SourceRows {
    pub rows: Vec<Arc<LibrarySource>>,
    /// Files whose hash decides something and is not known, in the folder's order.
    pub unmeasured: Vec<Arc<str>>,
}

/// One row per file. O(files + citations).
pub(super) fn source_rows(
    files: &[Arc<SourceFileRow>],
    wiki: &WikiNotes,
    measured: &Measurements,
    runs: &FinishedRuns,
    names: NameOrder,
) -> SourceRows {
    let mut rows = Vec::with_capacity(files.len());
    let mut unmeasured = Vec::new();
    let mut observed = Vec::new();
    let mut folders: HashSet<Arc<str>> = HashSet::new();
    for file in files {
        let cited = wiki
            .citations
            .get(&file.path)
            .map_or(&[][..], Vec::as_slice);
        let bytes = measured.bytes_of(file);
        let folder = folder_of(&file.path, &mut folders);
        let is_named = !cited.is_empty() && runs.has_named(&file.path);
        let row = source_row(file, cited, is_named, bytes, folder, names);
        if matches!(bytes, Bytes::Unmeasured) {
            // A page that only cites the source is behind it all the same once it changed.
            if cited.iter().any(|citation| citation.hash.is_some()) {
                unmeasured.push(Arc::clone(&file.path));
            } else if wiki.observed.contains(&*file.path) {
                observed.push(Arc::clone(&file.path));
            }
        }
        rows.push(Arc::new(row));
    }
    unmeasured.append(&mut observed);
    SourceRows { rows, unmeasured }
}

fn folder_of(path: &str, named: &mut HashSet<Arc<str>>) -> Arc<str> {
    let key = SourceGroupKey::folder_of(path).text();
    if let Some(name) = named.get(key.as_str()) {
        return Arc::clone(name);
    }
    let key: Arc<str> = key.into();
    named.insert(Arc::clone(&key));
    key
}

fn source_row(
    file: &SourceFileRow,
    cited: &[Citation],
    is_named: bool,
    bytes: Bytes<'_>,
    folder: Arc<str>,
    names: NameOrder,
) -> LibrarySource {
    let pages: Vec<&Citation> = cited
        .iter()
        .filter(|citation| !citation.is_answer)
        .collect();
    let its_own = its_pages(&pages, is_named);
    // Two files have the name, so what a page was written from is not known, nor what to read.
    let state = if file.is_named_twice {
        SourceCompileState::Unreadable
    } else {
        state_of(&pages, &its_own, bytes)
    };
    let actual = bytes.hash();
    let is_current =
        |citation: &Citation| citation.hash.is_some() && citation.hash.as_deref() == actual;
    // Without a page known to be current, one that recorded nothing is written again too.
    let has_current = its_own.iter().any(|citation| is_current(citation));
    let to_review = pages.iter().filter(|citation| match &citation.hash {
        Some(hash) => actual.is_some_and(|actual| **hash != *actual),
        None => state == SourceCompileState::Stale && !has_current,
    });
    let is_blank = file.bytes == 0 && state == SourceCompileState::NotCompiled;
    let covering = its_own
        .iter()
        .filter(|citation| is_current(citation) && !citation.is_truncated);
    LibrarySource {
        path: Arc::clone(&file.path),
        state,
        folder,
        is_blank,
        needs_compile: match state {
            SourceCompileState::NotCompiled => !is_blank,
            SourceCompileState::Stale | SourceCompileState::Partial => true,
            _ => false,
        },
        cited_by: slugs(cited.iter()),
        page: pages
            .iter()
            .filter(|citation| citation.is_subject)
            .max_by_key(|citation| citation.compiled_day)
            .map(|citation| Arc::clone(&citation.slug)),
        review_pages: slugs(to_review.copied()),
        compiled_day: (state == SourceCompileState::Compiled)
            .then(|| covering.filter_map(|citation| citation.compiled_day).min())
            .flatten(),
        write_ups: write_ups(cited, actual, names),
    }
}

/// The pages that make a source done: those about it, or else those a finished run left citing it.
fn its_pages<'a>(pages: &[&'a Citation], is_named: bool) -> Vec<&'a Citation> {
    let about = pages.iter().filter(|citation| citation.is_subject);
    let about: Vec<_> = about.copied().collect();
    if about.is_empty() && is_named {
        pages.to_vec()
    } else {
        about
    }
}

/// One page written from an older file makes the source stale, so the count of changed sources, the
/// legend and the pages to write again are one number. A part read counts only when no page read
/// it all.
fn state_of(pages: &[&Citation], its_own: &[&Citation], bytes: Bytes<'_>) -> SourceCompileState {
    if its_own.is_empty() {
        return SourceCompileState::NotCompiled;
    }
    // A page that recorded no hash cannot prove what it read.
    if pages.iter().all(|citation| citation.hash.is_none()) {
        return SourceCompileState::Stale;
    }
    let actual = match bytes {
        Bytes::Unmeasured => return SourceCompileState::Checking,
        Bytes::Unreadable => return SourceCompileState::Unreadable,
        Bytes::Hashed(hash) => hash,
    };
    let mut recorded = pages.iter().filter_map(|citation| citation.hash.as_deref());
    if recorded.any(|hash| hash != actual) {
        return SourceCompileState::Stale;
    }
    let mut current = its_own
        .iter()
        .filter(|citation| citation.hash.is_some())
        .peekable();
    if current.peek().is_none() {
        SourceCompileState::Stale
    } else if current.any(|citation| !citation.is_truncated) {
        SourceCompileState::Compiled
    } else {
        SourceCompileState::Partial
    }
}

fn freshness_of(citation: &Citation, actual: Option<&str>) -> WriteUpFreshness {
    match (citation.hash.as_deref(), actual) {
        // A saved answer starts without a hash, which claims no change of the file.
        (None, _) if citation.is_answer => WriteUpFreshness::Unchecked,
        (None, _) => WriteUpFreshness::Behind,
        (Some(_), None) => WriteUpFreshness::Unchecked,
        (Some(recorded), Some(actual)) if recorded != actual => WriteUpFreshness::Behind,
        _ if citation.is_truncated => WriteUpFreshness::Partial,
        _ => WriteUpFreshness::Current,
    }
}

fn slugs<'a>(cited: impl Iterator<Item = &'a Citation>) -> Vec<Arc<str>> {
    let mut slugs: Vec<_> = cited.map(|citation| Arc::clone(&citation.slug)).collect();
    utf16::sort(&mut slugs);
    slugs.dedup();
    slugs
}

fn write_ups(cited: &[Citation], actual: Option<&str>, names: NameOrder) -> Vec<LibraryWriteUp> {
    let mut links: Vec<LibraryWriteUp> = Vec::with_capacity(cited.len());
    for citation in cited {
        // A page that lists one source twice says the same of it twice.
        if links.last().is_some_and(|link| link.slug == citation.slug) {
            continue;
        }
        links.push(LibraryWriteUp {
            slug: Arc::clone(&citation.slug),
            title: Arc::clone(&citation.title),
            freshness: freshness_of(citation, actual),
            unhashed: citation.hash.is_none() && !citation.is_answer,
        });
    }
    links.sort_by(|left, right| names.compare(&left.slug, &right.slug));
    links
}

/// Every page's claim on every source, of a file that is gone too, for the doubts of the wiki's
/// column.
pub(super) fn claims<'a>(
    files: &'a [Arc<SourceFileRow>],
    wiki: &'a WikiNotes,
    measured: &'a Measurements,
) -> impl Iterator<Item = WriteUpLink<'a>> {
    let hashes: HashMap<&str, &str> = files
        .iter()
        .filter_map(|file| Some((&*file.path, measured.bytes_of(file).hash()?)))
        .collect();
    wiki.citations.iter().flat_map(move |(path, cited)| {
        let actual = hashes.get(&**path).copied();
        cited.iter().map(move |citation| WriteUpLink {
            slug: &citation.slug,
            is_behind: freshness_of(citation, actual) == WriteUpFreshness::Behind,
            is_unhashed: citation.hash.is_none(),
        })
    })
}
