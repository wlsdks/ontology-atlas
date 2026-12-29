//! A change as the page draws it.

use atlas_contract::{Count, Moment, wire};
use standing_reasons::{Change, Left, LinesIn, Said};

pub(super) const LONGEST_PATH: usize = 4096;
pub(super) const MOST_CONCEPTS: usize = 4000;
/// Files named under one change.
const FILES_NAMED: usize = 6;

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum WikiUnread {
    /// Atlas may not read the repository until the person chooses its folder.
    NotGranted,
    NoRepository,
    NoCommit,
    Unreadable,
}

/// A commit whose lines still stand.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct WikiChange {
    pub(crate) commit: String,
    pub(crate) committed_at: Option<Moment>,
    /// The subject without its type and its pull request.
    pub(crate) title: String,
    /// The first sentences of the reason; empty where the commit gives none in words.
    pub(crate) lead: String,
    pub(crate) paragraphs: Vec<String>,
    /// Its lines that stand here.
    pub(crate) lines: Count,
    /// The file with the most of them first.
    pub(crate) files: Vec<WikiFile>,
    /// Files beside those named.
    pub(crate) more_files: Count,
    /// The form of those lines, two numbers for each: the letters before its first one and before its end.
    pub(crate) shapes: Vec<u8>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct WikiFile {
    pub(crate) path: String,
    pub(crate) lines: Count,
}

impl WikiChange {
    pub(super) fn of(change: &Change, shapes: usize) -> Self {
        Self::told(
            change.commit.as_str(),
            &change.committed_at,
            &change.said,
            &change.left,
            shapes,
        )
    }

    pub(super) fn told(
        commit: &str,
        committed_at: &str,
        said: &Said,
        left: &Left,
        shapes: usize,
    ) -> Self {
        let files = left.files.iter().take(FILES_NAMED);
        let shapes = left.shapes.iter().take(shapes);
        Self {
            commit: commit.to_string(),
            committed_at: Moment::parse(committed_at),
            title: said.title.clone(),
            lead: said.lead().to_string(),
            paragraphs: said.paragraphs.clone(),
            lines: Count::of(left.lines),
            files: files.map(WikiFile::of).collect(),
            more_files: count(left.files.len().saturating_sub(FILES_NAMED)),
            shapes: shapes.flat_map(|one| [one.indent, one.length]).collect(),
        }
    }
}

impl WikiFile {
    fn of(file: &LinesIn) -> Self {
        Self {
            path: file.path.clone(),
            lines: Count::of(file.lines),
        }
    }
}

pub(super) fn count(many: usize) -> Count {
    Count::of(many as u64)
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct RecentChange {
    pub(crate) part: WikiPlace,
    pub(crate) change: WikiChange,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub(crate) enum WikiPlace {
    Concept { slug: String },
    Folder { path: String },
}
