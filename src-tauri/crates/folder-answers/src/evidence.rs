//! What Git and the working tree say of the held folder: how each concept stands on the code it
//! cites, when each note last changed, and which concepts a changed file touches and why.
//!
//! Nothing here runs Git or looks at the disk. [`EvidenceRows`] takes the rows out of the folder,
//! the caller asks Git about the paths they name after letting the folder go, and hands what it
//! learned back as [`GitFacts`]. The verdict itself is `vault-validation`'s, which the MCP server's
//! `validate_vault` gives too.

mod code_sources;
mod concept_names;
mod concept_reach;
mod concept_states;
mod file_concepts;
mod note_dates;
#[cfg(test)]
mod tests;

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, OnceLock};

use answer_format::whitespace::trim;
use open_folder::{ConceptRow, DocumentRow, OpenFolder, RelationRow, RelationType};
use serde::{Deserialize, Serialize};
#[cfg(feature = "typescript")]
use ts_rs::TS;
use vault_validation::{CitedPaths, CodeBaselines, PathChange};

pub use code_sources::{AROUND, SourceChoice};
pub use concept_names::{ConceptNames, NameNow};
pub use concept_reach::ConceptReach;
pub use concept_states::{CitingNotes, UnchangedPairs};
pub use file_concepts::{
    Belonging, CodeFolders, FILE_PATH_BYTES_MAX, FILES_PER_QUESTION_MAX, FileAnswer, FileConcepts,
    FileMark, FileReason, NotLookedAt, Placing,
};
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
    /// The same of every concept with a note of its own, a project's too, as `states` lists them;
    /// answered with `stale-notes`.
    MovedCode,
    /// The concepts each of these files touches and why, by its name alone. At most
    /// [`FILES_PER_QUESTION_MAX`] are looked at, and none longer than [`FILE_PATH_BYTES_MAX`].
    ConceptsOf {
        /// As an agent named them: absolute, in any worktree of a code folder, or relative.
        paths: Vec<String>,
        /// The folder the agent works in, which relative paths are read from; `null` reads them from
        /// the code folder.
        from: Option<String>,
        /// The slug of a project's note: a concept only other projects contain is left out.
        project: Option<String>,
    },
    /// Where the code of every concept is looked for, whether or not it cites any.
    CodeFolders,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(
    tag = "answer",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum EvidenceReply {
    /// Every concept in no list has nothing to compare: it cites no file, or one never committed.
    /// Positions are those of the folder's concepts.
    Measured {
        current: Vec<u32>,
        changed: Vec<ChangedConcept>,
        untold: Vec<UntoldConcept>,
        /// Where the cited code was looked for. The first is the repository around the folder.
        sources: Vec<CodeSource>,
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
    /// What the map says of each file asked, in the order asked.
    ConceptsOf {
        files: Vec<FileAnswer>,
    },
    CodeFolders {
        /// Of every concept `apart` does not name.
        usual: ConceptCodeFolder,
        apart: Vec<ConceptsOfCodeFolder>,
    },
}

/// The concepts whose code is in another folder than most.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct ConceptsOfCodeFolder {
    pub folder: ConceptCodeFolder,
    pub slugs: Vec<String>,
}

/// The one folder a concept's `path:` is read from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(
    tag = "state",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum ConceptCodeFolder {
    /// The concept's project has no connected folder and the map is in no repository.
    Unconnected,
    /// A folder is connected and nothing in it can be read now.
    Unread,
    Ready {
        /// The top folder on this computer.
        root: String,
        /// Whether Git dates its files and the notes, so a change after a note is seen.
        is_compared: bool,
    },
}

/// The file a person linked a concept to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct LinkedCodeFile {
    /// Under the concept's code folder, spelled as the disk spells it.
    pub path: String,
    /// Whether a commit can hold it, so that a change after the note is seen.
    pub is_compared: bool,
}

/// A repository the code a concept cites is looked for in: the folder connected for its project, or
/// the repository around the map when none is. Whether a file is gone, when it was deleted, what
/// moved and from which commit all come from this one place.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct CodeSource {
    /// The top folder on this computer; empty when the record that names it cannot be read.
    pub root: String,
    /// Whether it is a connected code folder.
    pub connected: bool,
    /// `false` for a connected folder that cannot be read now: nothing is said of its files, and no
    /// other place is searched instead.
    pub reached: bool,
    /// Whether any concept cites code in it.
    pub cited: bool,
}

/// A concept that cites code and that nothing is told of: the connected folder its code is in cannot
/// be read, or a history is cut short, as in a shallow clone, before its note or that code last changed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct UntoldConcept {
    pub concept: u32,
    /// The place in `sources` of the repository that is not reached or whose history is cut.
    pub source: u32,
}

/// A concept whose cited code moved after its note, or is gone.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct ChangedConcept {
    pub concept: u32,
    /// The cited file that changed last, by its name now; when none changed, the first one gone.
    pub path: String,
    /// The name the note cites it by, when commits moved it since.
    pub cited_as: Option<String>,
    pub gone: bool,
    /// Its place in `sources`.
    pub source: u32,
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
    /// The commit that dates the note.
    pub commit: String,
    pub changed_at: String,
    /// The connected code folder its files are in; `null` for the repository around the map.
    pub source: Option<String>,
    /// The commit of that repository its files are compared from: `commit` itself around the map,
    /// else the one the code stood at when the note was written. `null` when there is none so old.
    pub compared_from: Option<String>,
    pub moved: Vec<MovedCode>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct MovedCode {
    /// Its name now.
    pub path: String,
    /// The names it had before, the one the note cites it by first; empty for one no commit moved.
    pub earlier_names: Vec<String>,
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
    },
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
    /// When its note changed, in milliseconds since 1970. The reader's calendar says which day that is.
    #[cfg_attr(feature = "typescript", ts(type = "number"))]
    pub changed_at_ms: i64,
}

/// What Git and the working tree say of the paths a folder names.
#[derive(Debug, Clone, Default)]
pub struct GitFacts {
    /// By path under the folder.
    pub documents: HashMap<String, PathChange>,
    /// By source, in the order [`SourceChoice`] counts them.
    pub code: Vec<CodeFacts>,
    /// The documents that differ from their last commit; `None` when Git could not say.
    pub uncommitted: Option<HashSet<String>>,
}

/// What one repository says of the paths cited in it.
#[derive(Debug, Clone)]
pub struct CodeFacts {
    pub source: CodeSource,
    /// By path under the repository; empty for one that cannot be read.
    pub cited: HashMap<String, PathChange>,
    /// By the commit that dates a note, the commit of this repository its files are compared from;
    /// `None` where both are one repository and the commit is the same.
    pub baselines: Option<CodeBaselines>,
    /// Whether the history begins after the repository's first commit, as in a shallow clone.
    pub is_cut_short: bool,
}

impl CodeFacts {
    /// Where the file cited as `path` stands now, when commits moved it.
    pub fn moved_to(&self, path: &str) -> Option<&str> {
        self.cited.get(path)?.moved_to()
    }

    /// The names commits gave the file cited as `path`, the last one its name now.
    pub fn later_names(&self, path: &str) -> &[String] {
        let change = self.cited.get(path);
        change.map_or(&[], |change| change.later_names.as_slice())
    }

    /// The name of the file cited as `path` in the working tree.
    pub fn name_now<'a>(&'a self, path: &'a str) -> &'a str {
        self.moved_to(path).unwrap_or(path)
    }

    /// The commit of this repository that a note dated by `document_commit` is compared from.
    pub fn compared_from<'a>(&'a self, document_commit: &'a str) -> Option<&'a str> {
        match &self.baselines {
            None => Some(document_commit),
            Some(baselines) => baselines.of(document_commit),
        }
    }
}

/// The rows evidence is read from, taken out of the folder so that it is let go before Git runs.
#[derive(Clone)]
pub struct EvidenceRows {
    notes: Vec<Arc<DocumentRow>>,
    concepts: Vec<Arc<ConceptRow>>,
    contains: Vec<Arc<RelationRow>>,
    names: OnceLock<Arc<ConceptNames>>,
}

impl EvidenceRows {
    /// Copies pointers, no row. O(notes + concepts + relations).
    pub fn of(folder: &OpenFolder) -> Self {
        Self {
            names: OnceLock::new(),
            notes: folder.notes().to_vec(),
            concepts: folder.concepts().to_vec(),
            contains: folder
                .relations()
                .iter()
                .filter(|relation| relation.relation_type == RelationType::Contains)
                .cloned()
                .collect(),
        }
    }

    /// The path of every note, for a screen that dates them all.
    pub fn documents(&self) -> impl Iterator<Item = &str> {
        self.notes.iter().map(|note| &*note.path)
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
