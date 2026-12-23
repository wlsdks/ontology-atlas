//! The wiki pages judged against their contract, as `validate_wiki` judges them for an agent: the
//! text of each version of a page is read once, and only what judging needs of it is kept.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use confined_files::VaultRoot;
use open_folder::{DocumentRow, SourceFileRow};
use serde::Serialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;
use vault_document::Document;
use wiki_pages::{FolderPage, PageFacts, Problem, is_advisory_code, judge_folder, recorded_path};

use super::pages::{LibraryPage, concept_index, is_answer};

/// How long one answer reads pages before it tells the page what it has.
const READ_FOR: Duration = Duration::from_millis(150);
/// Judging the folder costs every page read so far, so each answer adds at least a quarter to them:
/// a wiki of any size is judged O(pages) times a constant.
const READ_SHARE: usize = 4;

/// What judging a page found.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
pub struct PageVerdict {
    /// Nothing is wrong but what a young wiki always shows: a page nobody links, or two from one
    /// source that do not link each other.
    pub ok: bool,
    /// The page's own problems, then those only the folder shows.
    #[cfg_attr(
        feature = "typescript",
        ts(
            type = "Array<{ code: string, message: string, line?: number, detail?: { key: string, values?: Record<string, string> } }>"
        )
    )]
    pub problems: Vec<Problem>,
}

/// One address of a source and the pages whose text cites it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
pub struct CitedPlace {
    /// What a citation writes after `#`.
    pub anchor: String,
    pub pages: Vec<CitingPage>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
pub struct CitingPage {
    pub slug: Arc<str>,
    pub title: Arc<str>,
}

#[derive(Debug)]
struct ReadPage {
    mtime: i64,
    facts: PageFacts,
    /// What a saved answer opens with; `None` for any other page.
    opening: Option<Arc<str>>,
}

#[derive(Debug, Default)]
pub(super) struct PageChecks {
    /// By slug; the last version read until the next one is, so a page is never unjudged again.
    read: HashMap<Arc<str>, ReadPage>,
    /// Pages that could not be opened, and the version that refused.
    unreadable: HashMap<Arc<str>, i64>,
    /// The verdicts, until a page is read again or the folder around them moves.
    verdicts: Option<HashMap<Arc<str>, PageVerdict>>,
}

/// What one go at the unread pages came to.
#[derive(Debug, Clone, Copy)]
pub(super) struct PagesRead {
    pub is_any_read: bool,
    pub is_some_left: bool,
}

impl PageChecks {
    /// The folder moved: its concepts, its sources or its pages may be others.
    pub fn folder_moved(&mut self) {
        self.verdicts = None;
        self.unreadable.clear();
    }

    /// Forgets the pages that left.
    pub fn keep_only(&mut self, pages: &[LibraryPage]) {
        let held: HashSet<&str> = judged(pages).map(|page| &*page.slug).collect();
        self.read.retain(|slug, _| held.contains(&**slug));
    }

    fn is_unread(&self, page: &LibraryPage) -> bool {
        let version = self.read.get(&page.slug).map(|read| read.mtime);
        version != Some(page.mtime) && self.unreadable.get(&page.slug) != Some(&page.mtime)
    }

    /// Whether some page's version is not read yet.
    pub fn is_behind(&self, pages: &[LibraryPage]) -> bool {
        judged(pages).any(|page| self.is_unread(page))
    }

    /// Reads some of the pages whose version is not read yet.
    pub fn read_more(&mut self, root: &Path, pages: &[LibraryPage]) -> PagesRead {
        let started = Instant::now();
        let at_least = self.read.len() / READ_SHARE;
        let waiting: Vec<_> = judged(pages).filter(|page| self.is_unread(page)).collect();
        let mut read = PagesRead {
            is_any_read: false,
            is_some_left: false,
        };
        if waiting.is_empty() {
            return read;
        }
        let Ok(root) = VaultRoot::open(root) else {
            return read;
        };
        for (count, page) in waiting.iter().enumerate() {
            if count > at_least && started.elapsed() >= READ_FOR {
                read.is_some_left = true;
                return read;
            }
            match read_text(&root, &page.slug) {
                Some(text) => {
                    let page_read = ReadPage {
                        mtime: page.mtime,
                        facts: PageFacts::read(&text),
                        opening: is_answer(&page.slug).then(|| opening_of(&text)),
                    };
                    self.read.insert(Arc::clone(&page.slug), page_read);
                    self.verdicts = None;
                    read.is_any_read = true;
                }
                None => {
                    self.unreadable.insert(Arc::clone(&page.slug), page.mtime);
                }
            }
        }
        read
    }

    /// The pages the last text read of a page links; none before it is read.
    pub fn links_of(&self, slug: &str) -> impl Iterator<Item = &str> {
        let read = self.read.get(slug).into_iter();
        read.flat_map(|read| read.facts.links.iter().map(|(target, _)| target.as_str()))
    }

    /// Where the pages read so far cite `source`: each anchor with the pages that name it, pages in
    /// the folder's order. O(cited paths of the pages read + citations of `source`).
    pub fn cited_places(&self, pages: &[Arc<LibraryPage>], source: &str) -> Vec<CitedPlace> {
        let mut places: Vec<CitedPlace> = Vec::new();
        let mut at: HashMap<&str, usize> = HashMap::new();
        for page in pages {
            let Some(read) = self.read.get(&page.slug) else {
                continue;
            };
            // Two spellings of one path may both name it, and each lists its own anchors.
            let of_source = read
                .facts
                .cited
                .iter()
                .filter(|cited| recorded_path(&cited.path) == source);
            let anchors: Vec<&str> = of_source
                .flat_map(|cited| &cited.anchors)
                .map(String::as_str)
                .collect();
            for anchor in anchors {
                let index = *at.entry(anchor).or_insert_with(|| {
                    places.push(CitedPlace {
                        anchor: anchor.to_string(),
                        pages: Vec::new(),
                    });
                    places.len() - 1
                });
                if let Some(place) = places.get_mut(index)
                    && place.pages.last().is_none_or(|last| last.slug != page.slug)
                {
                    place.pages.push(CitingPage {
                        slug: Arc::clone(&page.slug),
                        title: Arc::clone(&page.title),
                    });
                }
            }
        }
        places
    }

    /// Gives each page that was read its verdict. O(links + sources) of
    /// the pages read, and O(notes) when one names a concept, unless nothing moved since.
    pub fn judge(
        &mut self,
        pages: &mut [LibraryPage],
        notes: &[Arc<DocumentRow>],
        files: &[Arc<SourceFileRow>],
    ) {
        let read = &self.read;
        let verdicts = self
            .verdicts
            .get_or_insert_with(|| verdicts_of(read, pages, notes, files));
        for page in pages {
            page.verdict = verdicts.get(&page.slug).cloned();
            // The answer's own words: older files record a fixed English line as their summary.
            if let Some(opening) = read.get(&page.slug).and_then(|read| read.opening.as_ref()) {
                page.summary = Arc::clone(opening);
            }
        }
    }
}

/// The first line of prose an answer's Summary holds, as written; empty when it holds none.
fn opening_of(text: &str) -> Arc<str> {
    let document = Document::from_text(text);
    let body = document.body();
    let mut lines = body.lines().map(str::trim);
    lines
        .find(|line| *line == "## Summary")
        .and_then(|_| lines.find(|line| !line.is_empty()))
        .filter(|line| !line.starts_with("## "))
        .unwrap_or_default()
        .into()
}

/// The pages the contract is for.
fn judged(pages: &[LibraryPage]) -> impl Iterator<Item = &LibraryPage> {
    pages.iter().filter(|page| !page.is_furniture)
}

fn verdicts_of(
    read: &HashMap<Arc<str>, ReadPage>,
    pages: &[LibraryPage],
    notes: &[Arc<DocumentRow>],
    files: &[Arc<SourceFileRow>],
) -> HashMap<Arc<str>, PageVerdict> {
    let known: Vec<(&LibraryPage, &PageFacts, String)> = judged(pages)
        .filter_map(|page| {
            let facts = &read.get(&page.slug)?.facts;
            Some((page, facts, format!("{}.md", page.slug)))
        })
        .collect();
    let folder: Vec<FolderPage<'_>> = known
        .iter()
        .map(|(page, facts, path)| FolderPage {
            path,
            sources: subject_of(page, facts),
            links: &facts.links,
        })
        .collect();
    let sources: HashSet<String> = files.iter().map(|file| file.path.to_string()).collect();
    let names_concepts = known
        .iter()
        .any(|(_, facts, _)| !facts.describes.is_empty());
    let concepts = names_concepts.then(|| concept_index(notes));
    known
        .iter()
        .zip(judge_folder(&folder))
        .map(|((page, facts, _), of_folder)| {
            let mut problems = facts.problems(Some(&sources), concepts.as_ref());
            // Nothing is meant to link to an answer.
            problems.extend(
                of_folder
                    .into_iter()
                    .filter(|problem| !(is_answer(&page.slug) && problem.code == "orphan-page")),
            );
            let ok = problems
                .iter()
                .all(|problem| is_advisory_code(&problem.code));
            (Arc::clone(&page.slug), PageVerdict { ok, problems })
        })
        .collect()
}

/// The source two pages must share to be asked for a link: the one each is about, not one both
/// merely cite. An answer is about none.
fn subject_of<'a>(page: &LibraryPage, facts: &'a PageFacts) -> &'a [String] {
    if is_answer(&page.slug) {
        return &[];
    }
    facts.sources.get(..1).unwrap_or_default()
}

/// A page's text as the app reads a file: without a byte order mark, and with what is no UTF-8
/// replaced.
pub(super) fn read_text(root: &VaultRoot, slug: &str) -> Option<String> {
    let snapshot = root.read_path(slug).ok()?.read_snapshot().ok()??;
    let text = String::from_utf8_lossy(&snapshot.bytes);
    Some(text.strip_prefix('\u{feff}').unwrap_or(&text).to_string())
}
