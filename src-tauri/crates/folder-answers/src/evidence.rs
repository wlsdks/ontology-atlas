//! What Git and the working tree say of the held folder: how each concept stands on the code it
//! cites, when each note last changed, and which capabilities a changed file belongs to.
//!
//! Nothing here runs Git or looks at the disk. [`EvidenceRows`] takes the rows out of the folder,
//! the caller asks Git about the paths they name after letting the folder go, and hands what it
//! learned back as [`GitFacts`]. The verdict itself is `vault-validation`'s, which the MCP server's
//! `validate_vault` gives too.

mod cited_by;
mod concept_states;
mod note_dates;
#[cfg(test)]
mod tests;

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use answer_format::whitespace::trim;
use open_folder::{ConceptRow, DocumentRow, OpenFolder};
use serde::{Deserialize, Serialize};
#[cfg(feature = "typescript")]
use ts_rs::TS;
use vault_validation::{CitedPaths, PathChange};

pub use cited_by::cited_by;
pub use concept_states::CitingNotes;
pub use note_dates::doc_dates;

/// What a screen asks about evidence.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(
    tag = "ask",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum EvidenceQuestion {
    /// How each concept with a note of its own stands on the code it cites.
    States,
    /// The notes of domains, capabilities and elements whose cited code moved after them, with
    /// the commits a recheck reads the difference from.
    StaleNotes,
    /// The capabilities that cite each of these repository paths, or a folder it lies in.
    CitedBy {
        paths: Vec<String>,
        /// Only capabilities this project's note names, by its slug.
        project: Option<String>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(
    tag = "answer",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum EvidenceReply {
    /// Every concept in neither list is unknown: it cites nothing, or Git cannot date it.
    /// Positions are those of the folder's concepts.
    Measured {
        current: Vec<u32>,
        changed: Vec<ChangedConcept>,
    },
    /// No concept cites a path, so there is nothing to ask Git.
    NoPaths,
    /// The folder is in no repository, or Git cannot run here.
    Unreadable,
    /// History moved under every read, as in a rebase: what a screen shows stands.
    HistoryMoving,
    StaleNotes {
        notes: Vec<StaleNote>,
    },
    /// For each path asked, the positions of the capabilities' notes.
    CitedBy {
        capabilities: Vec<Vec<u32>>,
    },
}

/// A concept whose cited code moved after its note, or is gone.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct ChangedConcept {
    pub concept: u32,
    /// The cited file that moved last; when none moved, the first one gone.
    pub path: String,
    pub gone: bool,
    /// The first cited file that moved, in the order the note cites them; `null` when it is `path`.
    pub first_path: Option<String>,
    /// When `path` moved or was deleted; `null` for one Git never held.
    pub changed_at: Option<String>,
    /// The commit that moved `path`.
    pub commit: Option<String>,
    /// When the note itself last changed.
    pub document_changed_at: Option<String>,
}

/// A note whose cited code moved after it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct StaleNote {
    pub slug: String,
    pub path: String,
    /// The commit that dates the note, where its cited files are compared from.
    pub commit: String,
    pub changed_at: String,
    pub moved: Vec<MovedCode>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct MovedCode {
    pub path: String,
    pub commit: Option<String>,
}

/// What a screen asks about when notes changed.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(
    tag = "ask",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum DocDatesQuestion {
    /// When each note last changed.
    Dates,
    /// The concepts whose note changed lately.
    Recent {
        /// The reader's clock, in milliseconds since 1970.
        #[cfg_attr(feature = "typescript", ts(type = "number"))]
        now_ms: i64,
        /// `null` picks the widest of 7, 3 and 1 days that at most half the concepts pass.
        days: Option<u32>,
    },
    /// The notes changed within the last week, concepts or not.
    RecentNotes {
        /// The reader's clock, in milliseconds since 1970.
        #[cfg_attr(feature = "typescript", ts(type = "number"))]
        now_ms: i64,
        dated_by: DatedBy,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "kebab-case")]
pub enum DatedBy {
    /// Its last commit, or its file when no commit dates it.
    Commit,
    /// When its file was written; this asks no Git.
    File,
}

impl DocDatesQuestion {
    /// Whether the answer depends on what Git says.
    pub fn asks_git(&self) -> bool {
        !matches!(
            self,
            Self::RecentNotes {
                dated_by: DatedBy::File,
                ..
            }
        )
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(
    tag = "answer",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum DocDatesReply {
    /// A note in no commit's list is dated by its file: it changed since its last commit, has
    /// none, or Git could not be read.
    Dates { commits: Vec<DatedNotes> },
    /// The newest first.
    Recent {
        window_days: u32,
        concepts: Vec<RecentConcept>,
    },
    /// By position, the newest first.
    RecentNotes { notes: Vec<u32> },
    /// History moved under every read, as in a rebase: what a screen shows stands.
    HistoryMoving,
}

/// The notes one commit changed last, by position.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct DatedNotes {
    pub committed_at: String,
    pub notes: Vec<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct RecentConcept {
    pub concept: u32,
    /// Whole days; 0 is today.
    pub ago_days: u32,
}

/// What Git and the working tree say of the paths a folder names.
#[derive(Debug, Clone, Default)]
pub struct GitFacts {
    /// By path under the folder.
    pub documents: HashMap<String, PathChange>,
    /// By path under the repository.
    pub cited: HashMap<String, PathChange>,
    /// The documents that differ from their last commit; `None` when Git could not say.
    pub uncommitted: Option<HashSet<String>>,
}

/// The rows evidence is read from, taken out of the folder so that it is let go before Git runs.
#[derive(Clone)]
pub struct EvidenceRows {
    notes: Vec<Arc<DocumentRow>>,
    concepts: Vec<Arc<ConceptRow>>,
}

impl EvidenceRows {
    /// Copies pointers, no row. O(notes + concepts).
    pub fn of(folder: &OpenFolder) -> Self {
        Self {
            notes: folder.notes().to_vec(),
            concepts: folder.concepts().to_vec(),
        }
    }

    /// The path of every note with a kind, which Git is asked to date.
    pub fn documents(&self) -> impl Iterator<Item = &str> {
        self.notes
            .iter()
            .filter(|note| kind_of(note).is_some())
            .map(|note| &*note.path)
    }

    /// Every note's cited code. A note is listed by its file's name and by the `slug` it states.
    fn cited_paths(&self) -> CitedPaths<'_> {
        let stated = self.notes.iter().filter_map(|note| {
            let slug = note.frontmatter.text("slug").map(trim)?;
            (!slug.is_empty()).then_some((slug, &note.frontmatter))
        });
        // The file's name last, so no stated slug takes it from the note that has it.
        let filed = self
            .notes
            .iter()
            .map(|note| (&*note.slug, &note.frontmatter));
        CitedPaths::of(stated.chain(filed))
    }
}

fn kind_of(note: &DocumentRow) -> Option<&str> {
    note.frontmatter
        .text("kind")
        .map(trim)
        .filter(|kind| !kind.is_empty())
}

#[expect(
    clippy::cast_possible_truncation,
    reason = "a folder of 4 billion notes is past every walk's bound"
)]
const fn position(at: usize) -> u32 {
    at as u32
}
