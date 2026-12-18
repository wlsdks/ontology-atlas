//! The tree, census and folder shape of the held folder: one question per list a screen draws,
//! so an answer is as large as that list and never a copy of the folder.

mod related_notes;

use open_folder::OpenFolder;
use serde::{Deserialize, Serialize};
#[cfg(feature = "typescript")]
use ts_rs::TS;

pub use related_notes::{RELATED_NOTES_MAX, RelatedNote, RelatedNoteReason};

/// The list a screen asks of the open folder.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(
    tag = "list",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum TreeFactsQuestion {
    /// The notes about one project, the surest first.
    RelatedNotes {
        /// The project's slug, then every other name links use for it.
        names: Vec<String>,
        title: Option<String>,
        /// At most `RELATED_NOTES_MAX` are answered.
        limit: u32,
    },
}

/// The list asked for, under its name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(tag = "list", rename_all = "kebab-case")]
pub enum TreeFactsReply {
    RelatedNotes { notes: Vec<RelatedNote> },
}

/// Answers from the notes held, without reading a file.
pub fn tree_facts(folder: &OpenFolder, question: TreeFactsQuestion) -> TreeFactsReply {
    match question {
        TreeFactsQuestion::RelatedNotes {
            names,
            title,
            limit,
        } => TreeFactsReply::RelatedNotes {
            notes: related_notes::related_notes(folder.notes(), names, title, limit),
        },
    }
}
