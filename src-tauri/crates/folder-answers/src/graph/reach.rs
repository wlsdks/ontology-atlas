//! What a concept reaches: who depends on it and what it depends on, how far its relations go by
//! domain, and the shortest way between two concepts.

use std::collections::HashMap;
use std::sync::Arc;

use answer_format::collation::{chinese, compare_text, japanese, korean, sort_key};
use answer_format::utf16;
use folder_views::{
    Concept, ConceptGraph, ConceptKind, NameOrder, Relation, RelationKind, nearest_domains,
};
use open_folder::{ConceptRow, OpenFolder, RelationRow, RelationType};
use serde::{Deserialize, Serialize};
#[cfg(feature = "typescript")]
use ts_rs::TS;

use super::places::{Step, Way, places_of, steps};

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(tag = "ask", rename_all = "camelCase")]
pub enum ReachQuestion {
    /// Who depends on a concept and what it depends on, through any number of steps.
    Around { concept: String },
    /// How far a concept's relations go in one, two and three steps, by the domain reached.
    /// `locale` is the language the domains are named in.
    Outward { concept: String, locale: String },
    /// The shortest way between two concepts the map draws, along relations either way.
    Path { from: String, to: String },
}

/// The answer to the question of the same `ask`; null where the folder has no such concept, or no
/// way joins the two.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(tag = "ask", rename_all = "camelCase")]
pub enum ReachAnswer {
    Around { reach: Option<ConceptReach> },
    Outward { reach: Option<OutwardReach> },
    Path { path: Option<ShortPath> },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct ConceptReach {
    /// Every concept that depends on it, directly or through others, notes included.
    pub dependents: u32,
    /// Every concept it depends on, counted alike.
    pub dependencies: u32,
    /// The dependents the map draws, by the fewest dependencies to each: the first list is one
    /// away. A way through something the map does not draw is not taken.
    pub dependents_by_hop: Vec<Vec<Arc<str>>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct OutwardReach {
    /// Every concept the map draws.
    pub total_concepts: u32,
    /// Within one step, within two and within three.
    pub by_depth: [OutwardDepth; 3],
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct OutwardDepth {
    pub concepts: u32,
    /// The domain holding the most concepts first, then by name.
    pub domains: Vec<OutwardDomain>,
}

/// The concepts reached in one domain, or in none.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct OutwardDomain {
    pub domain: Option<Arc<str>>,
    pub title: Option<Arc<str>>,
    pub concepts: u32,
    /// Whether it is the domain the walk started in.
    pub is_own: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct ShortPath {
    /// The concepts passed, both ends included.
    pub concepts: Vec<Arc<str>>,
    /// The id of the relation each step takes, one fewer than the concepts.
    pub relations: Vec<String>,
}

const OUTWARD_DEPTH: usize = 3;

/// O(concepts and relations) to lay the graph out, then what the walk meets.
pub fn reach(folder: &OpenFolder, question: &ReachQuestion) -> ReachAnswer {
    let (concepts, relations) = (folder.concepts(), folder.relations());
    match question {
        ReachQuestion::Around { concept } => ReachAnswer::Around {
            reach: around(concepts, relations, concept),
        },
        ReachQuestion::Outward { concept, locale } => ReachAnswer::Outward {
            reach: outward(concepts, relations, concept, locale),
        },
        ReachQuestion::Path { from, to } => ReachAnswer::Path {
            path: shortest_path(concepts, relations, from, to),
        },
    }
}

fn is_on_map(concept: &ConceptRow) -> bool {
    ConceptKind::of(&concept.kind).is_on_map()
}

fn count_of(number: usize) -> u32 {
    u32::try_from(number).unwrap_or(u32::MAX)
}

fn around(
    concepts: &[Arc<ConceptRow>],
    relations: &[Arc<RelationRow>],
    concept: &str,
) -> Option<ConceptReach> {
    let places = places_of(concepts);
    let start = *places.get(concept)?;
    let on_map: Vec<bool> = concepts.iter().map(|concept| is_on_map(concept)).collect();
    let drawn = |place: u32| on_map.get(place as usize).copied().unwrap_or(false);
    let is_dependency = |relation: &RelationRow| relation.relation_type == RelationType::DependsOn;
    let total = |way| {
        steps(concepts.len(), &places, relations, way, |relation, _, _| {
            is_dependency(relation)
        })
        .reached(concepts.len(), start, usize::MAX)
        .iter()
        .map(Vec::len)
        .sum()
    };
    let dependents_by_hop = steps(
        concepts.len(),
        &places,
        relations,
        Way::Against,
        |relation, from, to| is_dependency(relation) && drawn(from) && drawn(to),
    )
    .reached(concepts.len(), start, usize::MAX)
    .into_iter()
    .map(|layer| ids(concepts, layer))
    .collect();
    Some(ConceptReach {
        dependents: count_of(total(Way::Against)),
        dependencies: count_of(total(Way::Along)),
        dependents_by_hop,
    })
}

fn ids(concepts: &[Arc<ConceptRow>], places: Vec<u32>) -> Vec<Arc<str>> {
    places
        .into_iter()
        .filter_map(|place| concepts.get(place as usize))
        .map(|concept| Arc::clone(&concept.id))
        .collect()
}

/// The domain each concept sits in, by place.
fn domains_of(concepts: &[Arc<ConceptRow>], relations: &[Arc<RelationRow>]) -> Vec<Option<u32>> {
    nearest_domains(&ConceptGraph::new(
        concepts.iter().map(|concept| Concept {
            id: &concept.id,
            kind: ConceptKind::of(&concept.kind),
            name: &concept.title,
            projects: &[] as &[&str],
        }),
        relations
            .iter()
            .filter(|relation| relation.relation_type == RelationType::Contains)
            .map(|relation| Relation {
                from: &relation.from,
                to: &relation.to,
                kind: RelationKind::Contains,
            }),
    ))
}

/// The name a drawing shows in the reader's language.
fn shown_name(concept: &ConceptRow, locale: &str) -> Arc<str> {
    concept
        .display_locales
        .as_ref()
        .and_then(|names| names.get(locale))
        .filter(|name| !name.is_empty())
        .or(concept.display.as_ref())
        .unwrap_or(&concept.title)
        .clone()
}

fn name_order(locale: &str) -> NameOrder {
    match locale {
        "ko" => NameOrder::new(korean::compare_text, korean::sort_key),
        "ja" => NameOrder::new(japanese::compare_text, japanese::sort_key),
        "zh" => NameOrder::new(chinese::compare_text, chinese::sort_key),
        _ => NameOrder::new(compare_text, sort_key),
    }
}

fn outward(
    concepts: &[Arc<ConceptRow>],
    relations: &[Arc<RelationRow>],
    concept: &str,
    locale: &str,
) -> Option<OutwardReach> {
    let places = places_of(concepts);
    let start = *places.get(concept)?;
    let layers = steps(concepts.len(), &places, relations, Way::Along, |_, _, _| {
        true
    })
    .reached(concepts.len(), start, OUTWARD_DEPTH);
    let domains = domains_of(concepts, relations);
    let domain_of = |place: u32| domains.get(place as usize).copied().flatten();
    let own = domain_of(start);
    let names = name_order(locale);

    let mut met: HashMap<Option<u32>, u32> = HashMap::new();
    let mut reached = 0;
    let by_depth = std::array::from_fn(|depth| {
        for &place in layers.get(depth).into_iter().flatten() {
            if concepts
                .get(place as usize)
                .is_some_and(|row| is_on_map(row))
            {
                *met.entry(domain_of(place)).or_default() += 1;
                reached += 1;
            }
        }
        let mut rows: Vec<OutwardDomain> = met
            .iter()
            .map(|(&domain, &count)| {
                let row = domain.and_then(|place| concepts.get(place as usize));
                OutwardDomain {
                    domain: row.map(|row| Arc::clone(&row.id)),
                    title: row.map(|row| shown_name(row, locale)),
                    concepts: count,
                    is_own: domain.is_some() && domain == own,
                }
            })
            .collect();
        rows.sort_by(|left, right| {
            right
                .concepts
                .cmp(&left.concepts)
                .then_with(|| {
                    names.compare_total(
                        left.title.as_deref().unwrap_or_default(),
                        right.title.as_deref().unwrap_or_default(),
                    )
                })
                .then_with(|| left.domain.cmp(&right.domain))
        });
        OutwardDepth {
            concepts: reached,
            domains: rows,
        }
    });
    Some(OutwardReach {
        total_concepts: count_of(concepts.iter().filter(|row| is_on_map(row)).count()),
        by_depth,
    })
}

pub(super) fn relation_name(relation: RelationType) -> &'static str {
    match relation {
        RelationType::Contains => RelationKind::Contains,
        RelationType::DependsOn => RelationKind::DependsOn,
        RelationType::Describes => RelationKind::Describes,
        RelationType::RelatedTo => RelationKind::RelatedTo,
        RelationType::IsA => RelationKind::IsA,
    }
    .name()
}

/// The id the page gives a relation.
fn relation_id(relation: &RelationRow) -> String {
    format!(
        "{}--{}-->{}",
        relation.from,
        relation_name(relation.relation_type),
        relation.to
    )
}

/// Breadth first, each concept's steps taken in the order of the id they lead to, the relation's
/// name and its id, so one folder always answers with one path.
fn shortest_path(
    concepts: &[Arc<ConceptRow>],
    relations: &[Arc<RelationRow>],
    from: &str,
    to: &str,
) -> Option<ShortPath> {
    let places = places_of(concepts);
    let drawn = |place: &u32| {
        concepts
            .get(*place as usize)
            .is_some_and(|concept| is_on_map(concept))
    };
    let start = *places.get(from).filter(|place| drawn(place))?;
    let end = *places.get(to).filter(|place| drawn(place))?;
    let around = steps(
        concepts.len(),
        &places,
        relations,
        Way::Both,
        |_, from, to| drawn(&from) && drawn(&to),
    );
    let id = |place: u32| {
        concepts
            .get(place as usize)
            .map_or("", |concept| &*concept.id)
    };
    let by_id = |left: &Step, right: &Step| {
        utf16::compare(id(left.to), id(right.to)).then_with(|| {
            let key = |step: &Step| {
                relations
                    .get(step.relation as usize)
                    .map(|relation| (relation_name(relation.relation_type), relation_id(relation)))
            };
            let (left, right) = (key(left), key(right));
            let names = left
                .as_ref()
                .map(|key| key.0)
                .cmp(&right.as_ref().map(|key| key.0));
            names.then_with(|| match (&left, &right) {
                (Some(left), Some(right)) => utf16::compare(&left.1, &right.1),
                _ => std::cmp::Ordering::Equal,
            })
        })
    };

    // The step that first met each concept, and where it was taken from.
    let mut met: Vec<Option<(u32, u32)>> = vec![None; concepts.len()];
    let mut queue = vec![start];
    let mut head = 0;
    while end != start
        && met.get(end as usize).copied().flatten().is_none()
        && let Some(&current) = queue.get(head)
    {
        head += 1;
        let mut next = around.from(current).to_vec();
        next.sort_by(by_id);
        for step in next {
            if step.to != start
                && let Some(slot) = met.get_mut(step.to as usize)
                && slot.is_none()
            {
                *slot = Some((current, step.relation));
                queue.push(step.to);
            }
        }
    }

    let mut passed = vec![end];
    let mut taken = Vec::new();
    let mut at = end;
    while at != start {
        let (before, relation) = met.get(at as usize).copied().flatten()?;
        taken.extend(relations.get(relation as usize).map(|row| relation_id(row)));
        passed.push(before);
        at = before;
    }
    passed.reverse();
    taken.reverse();
    Some(ShortPath {
        concepts: ids(concepts, passed),
        relations: taken,
    })
}
