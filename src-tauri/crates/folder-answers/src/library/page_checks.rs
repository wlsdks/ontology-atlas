//! The wiki pages judged against their contract, as `validate_wiki` judges them for an agent: the
//! text of each version of a page is read once, and only what judging needs of it is kept.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use confined_files::{VaultRoot, sha256_hex};
use open_folder::{DocumentRow, SourceFileRow};
use serde::Serialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;
use wiki_pages::{FolderPage, PageFacts, Problem, is_advisory_code, judge_folder, recorded_path};

use super::pages::{LibraryPage, concept_index};

const ANSWERS: &str = "wiki/answers/";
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
    answer_hash: Option<Box<str>>,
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
                    let answer_hash = page
                        .slug
                        .starts_with(ANSWERS)
                        .then(|| sha256_hex(text.as_bytes()).into());
                    let page_read = ReadPage {
                        mtime: page.mtime,
                        facts: PageFacts::read(&text),
                        answer_hash,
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

    /// Gives each page that was read its verdict, and an answer its hash. O(links + sources) of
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
            page.answer_hash = read
                .get(&page.slug)
                .and_then(|read| read.answer_hash.clone());
        }
    }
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
        .map(|(_, facts, path)| FolderPage {
            path,
            sources: &facts.sources,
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
            problems.extend(of_folder);
            let ok = problems
                .iter()
                .all(|problem| is_advisory_code(&problem.code));
            (Arc::clone(&page.slug), PageVerdict { ok, problems })
        })
        .collect()
}

/// A page's text as the app reads a file: without a byte order mark, and with what is no UTF-8
/// replaced.
pub(super) fn read_text(root: &VaultRoot, slug: &str) -> Option<String> {
    let snapshot = root.read_path(slug).ok()?.read_snapshot().ok()??;
    let text = String::from_utf8_lossy(&snapshot.bytes);
    Some(text.strip_prefix('\u{feff}').unwrap_or(&text).to_string())
}
