//! The held folder read the way its lists need it: the names of the reader's language, their
//! alphabet, and the concepts as numbers.

use std::sync::Arc;

use crate::FolderRows;
use answer_format::collation::{self, chinese, japanese, korean};
use answer_format::whitespace::trim;
use folder_views::{Concept, ConceptGraph, ConceptKind, NameOrder, Relation, RelationKind};
use open_folder::{ConceptRow, DocumentRow, RelationRow, RelationType};
use serde::Deserialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;

/// The language the screen is read in: which name a row shows, and the alphabet that orders them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "lowercase")]
pub enum ReaderLanguage {
    En,
    Ko,
    Ja,
    Zh,
}

impl ReaderLanguage {
    const fn code(self) -> &'static str {
        match self {
            Self::En => "en",
            Self::Ko => "ko",
            Self::Ja => "ja",
            Self::Zh => "zh",
        }
    }

    const fn name_key(self) -> &'static str {
        match self {
            Self::En => "display_en",
            Self::Ko => "display_ko",
            Self::Ja => "display_ja",
            Self::Zh => "display_zh",
        }
    }

    pub(super) const fn names(self) -> NameOrder {
        match self {
            Self::En => NameOrder::new(collation::compare_text, collation::sort_key),
            Self::Ko => NameOrder::new(korean::compare_text, korean::sort_key),
            Self::Ja => NameOrder::new(japanese::compare_text, japanese::sort_key),
            Self::Zh => NameOrder::new(chinese::compare_text, chinese::sort_key),
        }
    }

    /// What a concept's row is called.
    pub fn concept_name(self, concept: &ConceptRow) -> &str {
        let named = concept.display_locales.as_ref();
        named
            .and_then(|names| names.get(self.code()))
            .filter(|name| !name.is_empty())
            .or(concept.display.as_ref())
            .unwrap_or(&concept.title)
    }

    /// What a note's row is called: never a name whose bytes were read in the wrong encoding.
    pub(super) fn note_name(self, note: &DocumentRow) -> &str {
        let is_broken = |character| matches!(character, '\u{80}'..='\u{9f}' | '\u{fffd}');
        note.frontmatter
            .text(self.name_key())
            .map(trim)
            .filter(|name| !name.is_empty() && !name.contains(is_broken))
            .unwrap_or(&note.title)
    }
}

/// The page's graph under the names of one language; positions are those of `folder.concepts()` and
/// `folder.relations()`. O(concepts + relations).
pub(super) fn concept_graph(folder: &FolderRows, language: ReaderLanguage) -> ConceptGraph<'_> {
    let concepts = folder.concepts().iter().map(|concept| Concept {
        id: &concept.id,
        kind: ConceptKind::of(&concept.kind),
        name: language.concept_name(concept),
        projects: concept.project_ids.as_slice() as &[Arc<str>],
    });
    let relations = folder.relations().iter().map(|relation| Relation {
        from: &relation.from,
        to: &relation.to,
        kind: relation_kind(relation),
    });
    ConceptGraph::new(concepts, relations)
}

/// What a relation says, a container that only lists a concept told from the one that holds it.
pub(crate) const fn relation_kind(relation: &RelationRow) -> RelationKind {
    match relation.relation_type {
        RelationType::Contains if relation.listed_only.is_some() => RelationKind::Lists,
        RelationType::Contains => RelationKind::Contains,
        RelationType::DependsOn => RelationKind::DependsOn,
        RelationType::Describes => RelationKind::Describes,
        RelationType::RelatedTo => RelationKind::RelatedTo,
        RelationType::IsA => RelationKind::IsA,
    }
}
