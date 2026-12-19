//! The tree, census and folder shape of the held folder: one question per list a screen draws,
//! so an answer is as large as that list and never a copy of the folder.

mod concept_index;
mod documents_tree;
mod map_summary;
mod project_page;
mod reading;
mod related_notes;
#[cfg(test)]
pub(crate) mod tests;

use crate::FolderRows;
use serde::{Deserialize, Serialize};
#[cfg(feature = "typescript")]
use ts_rs::TS;

pub use concept_index::{
    ConceptHolding, ConceptIndex, MapCounts, REALM_CROSSINGS_MAX, RealmCrossing, RealmFacts,
};
pub use documents_tree::{DocumentsGroup, DocumentsSort, FolderOrder};
pub(crate) use map_summary::map_summary;
pub use map_summary::{MapKindCounts, VaultMapSummary};
pub use project_page::{CapabilityFacts, DomainFacts, ProjectFacts};
pub use reading::ReaderLanguage;
pub(crate) use reading::relation_kind;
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
    /// The map's index and the counts beside it.
    ConceptIndex { language: ReaderLanguage },
    /// One domain or project opened on its own.
    Realm {
        language: ReaderLanguage,
        /// The concept's id.
        concept: String,
        /// At most `REALM_CROSSINGS_MAX` are answered.
        crossings: u32,
    },
    /// What one project holds.
    Project {
        language: ReaderLanguage,
        slug: String,
    },
    /// The documents tree in the order its sidebar asks for.
    Documents {
        language: ReaderLanguage,
        group: DocumentsGroup,
        sort: DocumentsSort,
    },
    /// The notes about one project, the surest first.
    RelatedNotes {
        /// The project's slug, then every other name links use for it.
        names: Vec<String>,
        title: Option<String>,
        /// At most `RELATED_NOTES_MAX` are answered.
        limit: u32,
    },
    /// The folder's map as the first screen draws it before anyone opens the folder.
    MapSummary,
}

/// The list asked for, under its name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(tag = "list", rename_all = "kebab-case")]
pub enum TreeFactsReply {
    ConceptIndex {
        index: ConceptIndex,
    },
    /// `null` when the index lists no such concept.
    Realm {
        realm: Option<RealmFacts>,
    },
    Project {
        project: ProjectFacts,
    },
    /// Only the folders whose rows the order moves.
    Documents {
        folders: Vec<FolderOrder>,
    },
    RelatedNotes {
        notes: Vec<RelatedNote>,
    },
    MapSummary {
        summary: VaultMapSummary,
    },
}

/// Answers from the rows held, without reading a file.
pub fn tree_facts(folder: &FolderRows, question: TreeFactsQuestion) -> TreeFactsReply {
    match question {
        TreeFactsQuestion::ConceptIndex { language } => TreeFactsReply::ConceptIndex {
            index: concept_index::concept_index(folder, language),
        },
        TreeFactsQuestion::Realm {
            language,
            concept,
            crossings,
        } => TreeFactsReply::Realm {
            realm: concept_index::realm(folder, language, &concept, crossings),
        },
        TreeFactsQuestion::Project { language, slug } => TreeFactsReply::Project {
            project: project_page::project_page(folder, language, &slug),
        },
        TreeFactsQuestion::Documents {
            language,
            group,
            sort,
        } => TreeFactsReply::Documents {
            folders: documents_tree::documents_order(folder, language, group, sort),
        },
        TreeFactsQuestion::RelatedNotes {
            names,
            title,
            limit,
        } => TreeFactsReply::RelatedNotes {
            notes: related_notes::related_notes(folder.notes(), names, title, limit),
        },
        TreeFactsQuestion::MapSummary => TreeFactsReply::MapSummary {
            summary: map_summary(folder),
        },
    }
}
