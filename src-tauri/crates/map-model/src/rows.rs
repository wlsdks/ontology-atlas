//! The concepts and relations the map draws, from the folder Rust holds or from a request that
//! carries them. Both come to one shape here, so one function makes the model of either.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use open_folder::{ConceptRow, RelationRow};

use crate::graph::{Concept, ConceptKind, Relation, RelationType};

/// What the map draws of a folder, in the folder's order. A request and its reply name a concept by
/// its place in `concepts`, so that order is part of the format.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct MapRows {
    pub concepts: Vec<Concept>,
    pub relations: Vec<Relation>,
}

const fn type_of(relation_type: open_folder::RelationType) -> RelationType {
    match relation_type {
        open_folder::RelationType::Contains => RelationType::Contains,
        open_folder::RelationType::DependsOn => RelationType::DependsOn,
        open_folder::RelationType::Describes => RelationType::Describes,
        open_folder::RelationType::RelatedTo => RelationType::RelatedTo,
        open_folder::RelationType::IsA => RelationType::IsA,
    }
}

impl MapRows {
    /// The rows of the folder Rust holds, each concept called what `name_of` says. A relation with
    /// an end the map does not draw stays out of the model, so it may stay in the list.
    /// O(concepts + relations).
    pub fn held<'r>(
        concepts: &'r [Arc<ConceptRow>],
        relations: &[Arc<RelationRow>],
        name_of: impl Fn(&'r ConceptRow) -> &'r str,
    ) -> Self {
        let concepts = concepts.iter().filter_map(|row| {
            let kind = ConceptKind::named(&row.kind);
            (kind != ConceptKind::Other).then(|| Concept {
                id: Arc::clone(&row.id),
                name: Arc::from(name_of(row)),
                kind,
            })
        });
        let relations = relations.iter().map(|row| Relation {
            from: Arc::clone(&row.from),
            to: Arc::clone(&row.to),
            relation_type: type_of(row.relation_type),
        });
        Self {
            concepts: concepts.collect(),
            relations: relations.collect(),
        }
    }

    /// The concepts at `places` and the relations between them, as if the folder held no others.
    /// O(concepts + relations).
    pub(crate) fn within(self, places: &HashSet<usize>) -> Self {
        let concepts: Vec<Concept> = self
            .concepts
            .into_iter()
            .enumerate()
            .filter(|(place, _)| places.contains(place))
            .map(|(_, concept)| concept)
            .collect();
        let kept: HashSet<Arc<str>> = concepts.iter().map(|c| Arc::clone(&c.id)).collect();
        let relations = self
            .relations
            .into_iter()
            .filter(|relation| kept.contains(&relation.from) && kept.contains(&relation.to))
            .collect();
        Self {
            concepts,
            relations,
        }
    }

    /// Each concept's place by its id.
    pub(crate) fn places(table: &[String]) -> HashMap<&str, u32> {
        table.iter().map(String::as_str).zip(0_u32..).collect()
    }
}
