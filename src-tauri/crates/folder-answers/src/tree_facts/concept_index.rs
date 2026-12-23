use folder_views::{ConceptKind, IndexTree, domain_census, map_census};
use serde::Serialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;

use super::reading::{ReaderLanguage, concept_graph};
use crate::FolderRows;

/// No ledger lists more relations leaving its realm than this.
pub const REALM_CROSSINGS_MAX: u32 = 50;

/// The map's index from top to bottom, and the counts its rows and the map's badges show.
/// Concepts are named by their position in the folder's list of them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
pub struct ConceptIndex {
    pub concepts: Vec<u32>,
    /// Per row of `concepts`, its steps from the top.
    pub depths: Vec<u32>,
    pub map: MapCounts,
    /// Every domain and project, the fullest first.
    pub holdings: Vec<ConceptHolding>,
}

/// What the map draws.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
pub struct MapCounts {
    pub concepts: u32,
    pub relations: u32,
}

/// What one concept holds, through any number of steps.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
pub struct ConceptHolding {
    pub concept: u32,
    pub domains: u32,
    pub capabilities: u32,
    pub elements: u32,
}

/// One domain or project opened on its own.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
pub struct RealmFacts {
    pub elements: u32,
    pub capabilities: u32,
    pub domains: u32,
    /// Steps from the realm to what it holds deepest.
    pub depth: u32,
    /// Every relation that leaves the realm, containment left out.
    pub boundary: u32,
    /// The first of them, by kind, then the names of their ends.
    pub crossings: Vec<RealmCrossing>,
}

/// A relation that leaves the realm, by its position in the folder's relations.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
pub struct RealmCrossing {
    pub relation: u32,
    /// The concept on the other side.
    pub outside: u32,
    /// Where a click goes: the domain around it, or itself.
    pub jump: u32,
}

/// O(concepts + relations), and one sort per list of siblings: built fresh, since even at 20,000
/// notes it costs less than keeping it between saves would be worth.
pub(super) fn concept_index(folder: &FolderRows, language: ReaderLanguage) -> ConceptIndex {
    let graph = concept_graph(folder, language);
    let (concepts, depths) = IndexTree::new(&graph, language.names())
        .rows(&graph)
        .into_iter()
        .map(|row| (row.concept, row.depth))
        .unzip();
    let drawn = map_census(&graph);
    let counted = [ConceptKind::Domain, ConceptKind::Project];
    ConceptIndex {
        concepts,
        depths,
        map: MapCounts {
            concepts: drawn.concepts,
            relations: drawn.relations,
        },
        holdings: domain_census(&graph, language.names(), &counted)
            .into_iter()
            .map(|row| ConceptHolding {
                concept: row.concept,
                domains: row.domains,
                capabilities: row.capabilities,
                elements: row.elements,
            })
            .collect(),
    }
}

/// `None` when the index lists no concept `id`.
pub(super) fn realm(
    folder: &FolderRows,
    language: ReaderLanguage,
    id: &str,
    crossings: u32,
) -> Option<RealmFacts> {
    let graph = concept_graph(folder, language);
    let concept = graph.position_of(id)?;
    let index = IndexTree::new(&graph, language.names());
    let most = crossings.min(REALM_CROSSINGS_MAX) as usize;
    let ledger = folder_views::realm_ledger(&graph, &index, concept, most)?;
    Some(RealmFacts {
        elements: ledger.elements,
        capabilities: ledger.capabilities,
        domains: ledger.domains,
        depth: ledger.depth,
        boundary: ledger.boundary,
        crossings: ledger
            .crossings
            .into_iter()
            .map(|crossing| RealmCrossing {
                relation: crossing.relation,
                outside: crossing.outside,
                jump: crossing.jump,
            })
            .collect(),
    })
}
