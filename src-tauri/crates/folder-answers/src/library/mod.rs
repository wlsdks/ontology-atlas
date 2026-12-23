//! The Library of the held folder: what became of each file under `sources/`, the wiki pages and
//! what judging them found, and the lists the screen draws of both.
//!
//! What a question needs of the folder is taken from it in an instant ([`HeldNotes`]) and answered
//! apart from it, so no save waits for a page to be read. Hashes are measured elsewhere and told
//! here with each question; a source whose hash decides something and is not told is `checking`.

mod answer_reviews;
mod answers;
mod changes;
mod page_checks;
mod pages;
mod progress;
mod reader;
mod round_check;
mod runs;
mod source_words;
mod sources;
mod sources_table;
mod wiki_column;

#[cfg(test)]
mod tests;

use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, PoisonError};

use folder_views::SourceGroups;
use open_folder::{DocumentRow, OpenFolder, SourceFileRow, Splice};
use serde::{Deserialize, Serialize};
#[cfg(feature = "typescript")]
use ts_rs::TS;

pub use answer_reviews::{AnswerReview, AnswerReviews};
pub use answers::{AnswerHistoryProblem, AnswerStanding};
pub use page_checks::{CitedPlace, CitingPage, PageVerdict};
pub use pages::LibraryPage;
pub use progress::{SourceProgress, SourceProgressPoint, SourceProgressUnit, SourcesByState};
pub use reader::{LibraryReader, ZoneOffset};
pub use round_check::{RoundCheck, RoundScope};
pub use sources::{
    LibrarySource, LibraryWriteUp, MeasuredSource, SourceCompileState, WriteUpFreshness,
};
pub use sources_table::{
    AlikeFolders, PickedGroups, SourcesTable, TableAsked, TableColumn, TableGrouping, TablePick,
    TableRow, TableRowKind, TableSort,
};
pub use wiki_column::{
    CheckFinding, CheckFindingCode, WikiColumn, WikiRow, WikiRowGroup, WikiRowReason,
};

use answer_reviews::{Reviewed, answer_reviews};
use page_checks::PageChecks;
use pages::{WikiNotes, is_answer};
use runs::FinishedRuns;
use source_words::SourceWords;
use sources::{Measurements, SourceRows, claims, source_rows};
use wiki_column::{Doubts, HeldColumn};

/// How many open folders keep their Library; the least lately asked is worked out again.
const FOLDERS_KEPT: usize = 4;
/// Paths to measure named in one answer; the rest are named once these are told.
const UNMEASURED_NAMED: usize = 4096;

/// One question about the Library.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(
    tag = "asks",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum LibraryQuestion {
    /// Every source and page, as a change of the answer the page holds. A first one reads no page,
    /// so the rows are there at once; each one after it reads some that are unread.
    Rows {
        /// The number of the answer held; `null` starts again, and forgets what was measured.
        base: Option<u32>,
        /// Files measured since the last answer.
        measured: Vec<MeasuredSource>,
    },
    /// The wiki's column.
    WikiColumn {
        findings: Vec<CheckFinding>,
        /// The key of a group to list whole.
        whole: Option<String>,
        /// Slugs to list whatever their group shows.
        named: Vec<String>,
    },
    /// Where the pages read so far cite one source.
    CitedPlaces {
        source: String,
    },
    /// The saved answers that ask to be looked at again.
    AnswerReviews {},
    SourcesTable(TableAsked),
    /// The folders a row of alike ones stands for, of the table asked for.
    FoldersAlike {
        key: String,
        table: TableAsked,
    },
    /// One pass of a round over its own hashes, and the rows its brief is written from.
    Round {
        /// `null` for a round that judges nothing.
        scope: Option<RoundScope>,
        /// Measured for this pass: nothing measured before it counts.
        measured: Vec<MeasuredSource>,
        /// Sources to give the rows of, beside the stale ones.
        sources: Vec<String>,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct LibraryRows {
    /// Names this answer, as the next question's `base`.
    pub answer: u32,
    /// In the folder's order, one per file.
    #[cfg_attr(feature = "typescript", ts(type = "Array<Splice<LibrarySource>>"))]
    pub sources: Vec<Splice<LibrarySource>>,
    /// In the folder's order.
    #[cfg_attr(feature = "typescript", ts(type = "Array<Splice<LibraryPage>>"))]
    pub pages: Vec<Splice<LibraryPage>>,
    /// Sources the write button acts on.
    pub needs_compile: u32,
    /// Files to measure next.
    pub unmeasured: Vec<Arc<str>>,
    /// Some pages are still to be read; asking again reads more of them.
    pub is_reading_pages: bool,
    pub progress: SourceProgress,
    /// The newest page by its own date, and the newest that is no saved answer.
    pub newest_page: Option<Arc<str>>,
    pub newest_written_up: Option<Arc<str>>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(
    tag = "answers",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum LibraryReply {
    Rows(LibraryRows),
    /// The answer named as `base` is not held here any more: ask again with `null` and everything
    /// measured.
    BaseForgotten,
    WikiColumn(WikiColumn),
    CitedPlaces {
        places: Vec<CitedPlace>,
    },
    AnswerReviews(AnswerReviews),
    SourcesTable(SourcesTable),
    FoldersAlike {
        keys: Vec<String>,
    },
    Round {
        check: Option<RoundCheck>,
        sources: Vec<Arc<LibrarySource>>,
        /// The pages a draft may revise; empty after a check that found nothing to write again.
        pages: Vec<Arc<LibraryPage>>,
    },
}

/// The folder moved past the revision a question was asked on before it was answered.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Outdated;

/// What the Library needs of a held folder at one revision.
#[derive(Debug)]
pub struct HeldNotes {
    open_id: u32,
    revision: u32,
    root: PathBuf,
    notes: Vec<Arc<DocumentRow>>,
    files: Vec<Arc<SourceFileRow>>,
}

impl HeldNotes {
    /// A count and a copy of pointers: 0.2 ms at 20,000 notes.
    pub fn of(folder: &OpenFolder) -> Self {
        Self {
            open_id: folder.open_id(),
            revision: folder.revision(),
            root: folder.root_path().to_path_buf(),
            notes: folder.notes().to_vec(),
            files: folder.sources().to_vec(),
        }
    }
}

/// The Library of each open folder, held between questions so that each costs what moved.
#[derive(Debug)]
pub struct Libraries(Mutex<Vec<(u32, Arc<Mutex<Library>>)>>);

impl Default for Libraries {
    fn default() -> Self {
        Self::new()
    }
}

impl Libraries {
    pub const fn new() -> Self {
        Self(Mutex::new(Vec::new()))
    }

    /// Answers from the folder as `held` has it. Questions about one folder wait for each other.
    pub fn answer(
        &self,
        held: HeldNotes,
        reader: &LibraryReader,
        question: LibraryQuestion,
    ) -> Result<LibraryReply, Outdated> {
        let library = self.of(held.open_id);
        let mut library = library.lock().unwrap_or_else(PoisonError::into_inner);
        library.answer(held, reader, question)
    }

    fn of(&self, open_id: u32) -> Arc<Mutex<Library>> {
        let mut kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let at = kept.iter().position(|(id, _)| *id == open_id);
        let library = at.map_or_else(Arc::default, |at| kept.remove(at).1);
        kept.insert(0, (open_id, Arc::clone(&library)));
        kept.truncate(FOLDERS_KEPT);
        library
    }
}

/// What the last answer told, which the next one is a change of.
#[derive(Debug)]
struct Told {
    answer: u32,
    sources: Vec<Arc<LibrarySource>>,
    pages: Vec<Arc<LibraryPage>>,
}

/// Everything worked out from one folder. A part that is `None` is worked out when a question needs
/// it; what it was worked out from moving takes it away.
#[derive(Debug, Default)]
struct Library {
    held: Option<HeldNotes>,
    /// The zone and the language the parts below are read in.
    read_in: Option<(Vec<ZoneOffset>, String)>,
    measured: Measurements,
    checks: PageChecks,
    runs: FinishedRuns,
    words: SourceWords,
    wiki: Option<WikiNotes>,
    sources: Option<SourceRows>,
    /// The pages with their verdicts.
    pages: Option<Vec<Arc<LibraryPage>>>,
    groups: Option<SourceGroups>,
    column: Option<HeldColumn>,
    told: Option<Told>,
    answers: u32,
}

/// The parts a question is answered from, as they are now.
struct Parts<'a> {
    held: &'a HeldNotes,
    wiki: &'a WikiNotes,
    measured: &'a Measurements,
    runs: &'a FinishedRuns,
    sources: &'a SourceRows,
    pages: &'a [Arc<LibraryPage>],
}

impl Library {
    fn answer(
        &mut self,
        held: HeldNotes,
        reader: &LibraryReader,
        question: LibraryQuestion,
    ) -> Result<LibraryReply, Outdated> {
        self.follow(held, reader)?;
        Ok(match question {
            LibraryQuestion::Rows { base, measured } => self.rows(base, measured, reader),
            LibraryQuestion::WikiColumn {
                findings,
                whole,
                named,
            } => {
                let mut column = self
                    .column
                    .take()
                    .unwrap_or_else(|| HeldColumn::new(reader));
                if let Some(parts) = self.parts(reader) {
                    let claims = claims(&parts.held.files, parts.wiki, parts.measured);
                    let doubts = Doubts {
                        findings: &findings,
                        claims: claims.collect(),
                    };
                    column.follow(reader, parts.pages, &doubts);
                }
                let reply = column.column(whole.as_deref(), &named);
                self.column = Some(column);
                LibraryReply::WikiColumn(reply)
            }
            LibraryQuestion::CitedPlaces { source } => {
                let pages = self
                    .parts(reader)
                    .map_or_else(Vec::new, |parts| parts.pages.to_vec());
                LibraryReply::CitedPlaces {
                    places: self.checks.cited_places(&pages, &source),
                }
            }
            LibraryQuestion::AnswerReviews {} => LibraryReply::AnswerReviews(self.reviews(reader)),
            LibraryQuestion::SourcesTable(asked) => {
                let groups = self.counted(reader);
                let (files, rows) = self.source_rows();
                let table =
                    sources_table::sources_table(&groups, files, rows, &asked, reader.today());
                self.groups = Some(groups);
                LibraryReply::SourcesTable(table)
            }
            LibraryQuestion::FoldersAlike { key, table } => {
                let groups = self.counted(reader);
                let (files, rows) = self.source_rows();
                let keys = sources_table::folders_alike(
                    &groups,
                    files,
                    rows,
                    &key,
                    &table,
                    reader.today(),
                );
                self.groups = Some(groups);
                LibraryReply::FoldersAlike { keys }
            }
            LibraryQuestion::Round {
                scope,
                measured,
                sources,
            } => self.round(scope.as_ref(), measured, &sources, reader),
        })
    }

    /// Takes the folder and the reader as they are now, and forgets what either moved.
    fn follow(&mut self, held: HeldNotes, reader: &LibraryReader) -> Result<(), Outdated> {
        if let Some(before) = &self.held {
            if before.revision > held.revision {
                return Err(Outdated);
            }
            let has_moved_files = !same_rows(&before.files, &held.files);
            let has_moved_notes = !same_rows(&before.notes, &held.notes);
            if has_moved_files {
                self.measured.keep_only(&held.files);
            }
            if has_moved_notes {
                self.wiki = None;
            }
            if has_moved_files || has_moved_notes {
                self.checks.folder_moved();
                self.forget_rows();
                self.pages = None;
            }
        }
        self.held = Some(held);
        let read_in = (&reader.zone, &reader.language);
        if self
            .read_in
            .as_ref()
            .map(|(zone, language)| (zone, language))
            != Some(read_in)
        {
            self.read_in = Some((reader.zone.clone(), reader.language.clone()));
            self.wiki = None;
            self.pages = None;
            self.column = None;
            self.forget_rows();
        }
        Ok(())
    }

    fn forget_rows(&mut self) {
        self.sources = None;
        self.groups = None;
    }

    /// Works out what is missing. O(notes + files) after either moved.
    fn parts(&mut self, reader: &LibraryReader) -> Option<Parts<'_>> {
        let held = self.held.as_ref()?;
        let checks = &mut self.checks;
        let runs = &mut self.runs;
        let wiki = self.wiki.get_or_insert_with(|| {
            runs.follow(&held.root, &held.notes);
            let wiki = WikiNotes::of(&held.notes, reader);
            checks.keep_only(&wiki.pages);
            wiki
        });
        let sources = self.sources.get_or_insert_with(|| {
            source_rows(&held.files, wiki, &self.measured, runs, reader.names())
        });
        let pages = self.pages.get_or_insert_with(|| {
            let mut pages = wiki.pages.clone();
            checks.judge(&mut pages, &held.notes, &held.files);
            pages.into_iter().map(Arc::new).collect()
        });
        Some(Parts {
            held,
            wiki,
            measured: &self.measured,
            runs,
            sources,
            pages,
        })
    }

    fn reviews(&mut self, reader: &LibraryReader) -> AnswerReviews {
        let _ = self.parts(reader);
        let (Some(held), Some(wiki)) = (&self.held, &self.wiki) else {
            return AnswerReviews {
                reviews: Vec::new(),
                is_reading: false,
            };
        };
        let given = Reviewed {
            root: &held.root,
            notes: &held.notes,
            files: &held.files,
            wiki,
            measured: &self.measured,
            checks: &self.checks,
        };
        answer_reviews(&given, &mut self.words)
    }

    fn counted(&mut self, reader: &LibraryReader) -> SourceGroups {
        if let Some(groups) = self.groups.take() {
            return groups;
        }
        self.parts(reader)
            .map_or_else(SourceGroups::default, |parts| {
                sources_table::source_groups(&parts.held.files, &parts.sources.rows)
            })
    }

    fn source_rows(&self) -> (&[Arc<SourceFileRow>], &[Arc<LibrarySource>]) {
        (
            self.held.as_ref().map_or(&[], |held| &held.files),
            self.sources.as_ref().map_or(&[], |sources| &sources.rows),
        )
    }

    fn rows(
        &mut self,
        base: Option<u32>,
        measured: Vec<MeasuredSource>,
        reader: &LibraryReader,
    ) -> LibraryReply {
        if base.is_some() && base != self.told.as_ref().map(|told| told.answer) {
            return LibraryReply::BaseForgotten;
        }
        if base.is_none() {
            self.told = None;
            self.measured = Measurements::default();
        }
        if base.is_none() || !measured.is_empty() {
            self.measured.add(measured);
            self.forget_rows();
        }
        let is_reading_pages = self.read_pages(reader, base.is_some());
        let (mut sources, mut pages) = match self.parts(reader) {
            Some(parts) => (parts.sources.rows.clone(), parts.pages.to_vec()),
            None => (Vec::new(), Vec::new()),
        };
        let (told_sources, told_pages) = match &self.told {
            Some(told) => (told.sources.as_slice(), told.pages.as_slice()),
            None => (&[][..], &[][..]),
        };
        let source_changes = changes::splices(told_sources, &mut sources);
        let page_changes = changes::splices(told_pages, &mut pages);
        let unmeasured = self
            .sources
            .as_ref()
            .map_or(&[][..], |rows| &rows.unmeasured);
        let written_up = pages.iter().filter(|page| !is_answer(&page.slug));
        let names = reader.names();
        self.answers = self.answers.wrapping_add(1);
        let reply = LibraryRows {
            answer: self.answers,
            sources: source_changes,
            pages: page_changes,
            needs_compile: changes::count(sources.iter().filter(|row| row.needs_compile).count()),
            unmeasured: unmeasured.iter().take(UNMEASURED_NAMED).cloned().collect(),
            is_reading_pages,
            progress: progress::source_progress(sources.iter().map(|row| &**row), reader),
            newest_page: pages::newest(pages.iter(), names),
            newest_written_up: pages::newest(written_up, names),
        };
        self.told = Some(Told {
            answer: self.answers,
            sources,
            pages,
        });
        LibraryReply::Rows(reply)
    }

    /// Reads some of the unread pages when `may_read`, and answers whether some are left.
    fn read_pages(&mut self, reader: &LibraryReader, may_read: bool) -> bool {
        if self.parts(reader).is_none() {
            return false;
        }
        let (Some(held), Some(wiki)) = (&self.held, &self.wiki) else {
            return false;
        };
        if !may_read {
            return self.checks.is_behind(&wiki.pages);
        }
        let read = self.checks.read_more(&held.root, &wiki.pages);
        if read.is_any_read {
            self.pages = None;
        }
        read.is_some_left
    }

    /// Judged from this pass's hashes alone, whatever the Library holds.
    fn round(
        &mut self,
        scope: Option<&RoundScope>,
        measured: Vec<MeasuredSource>,
        wanted: &[String],
        reader: &LibraryReader,
    ) -> LibraryReply {
        let mut fresh = Measurements::default();
        fresh.add(measured);
        let Some(parts) = self.parts(reader) else {
            return LibraryReply::Round {
                check: None,
                sources: Vec::new(),
                pages: Vec::new(),
            };
        };
        let files = &parts.held.files;
        let rows = source_rows(files, parts.wiki, &fresh, parts.runs, reader.names()).rows;
        let check = scope.map(|scope| round_check::round_check(&rows, &parts.wiki.pages, scope));
        let mut wanted: HashSet<&str> = wanted.iter().map(String::as_str).collect();
        wanted.extend(
            check
                .iter()
                .flat_map(|check| &check.stale_sources)
                .map(|path| &**path),
        );
        let sources = rows.iter().filter(|row| wanted.contains(&*row.path));
        let needs_pages = check
            .as_ref()
            .is_none_or(|check| !check.stale_sources.is_empty());
        let pages = parts
            .pages
            .iter()
            .filter(|page| needs_pages && page.is_listed());
        LibraryReply::Round {
            sources: sources.cloned().collect(),
            pages: pages.cloned().collect(),
            check,
        }
    }
}

/// Whether the two lists hold the same rows: the folder hands on every row it did not read again.
fn same_rows<Row>(before: &[Arc<Row>], after: &[Arc<Row>]) -> bool {
    before.len() == after.len()
        && before
            .iter()
            .zip(after)
            .all(|(before, after)| Arc::ptr_eq(before, after))
}
