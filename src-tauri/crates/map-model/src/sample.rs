//! The graph the website's sample page draws and reads its panel from: every drawn concept with
//! what its panel shows, and every relation between two of them. A neighbour is named by its place
//! in the list of concepts, so the page downloads each name once.

use std::collections::{HashMap, HashSet};

use answer_format::utf16;
use serde::Serialize;

use crate::graph::{Concept, ConceptKind, Relation, RelationType};

/// A concept of the sample folder and its opening paragraph.
#[derive(Clone, Debug)]
pub struct SampleNode {
    pub concept: Concept,
    pub summary: Option<String>,
}

/// A relation of the sample folder and the document that states it.
#[derive(Clone, Debug)]
pub struct SampleRelation {
    pub relation: Relation,
    pub source: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SampleConcept<'a> {
    pub id: &'a str,
    pub name: &'a str,
    pub kind: ConceptKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<&'a str>,
    /// The concept most relations point at, the first by id of equals.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub hub: bool,
    /// The relations that start or end at it.
    pub links: usize,
    /// The capabilities and elements under it.
    pub members: usize,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub needs: Vec<usize>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub needed_by: Vec<usize>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub contains: Vec<usize>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub belongs_to: Vec<usize>,
    /// Neighbours `related_to` joins, whichever of the two states it.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub related: Vec<usize>,
}

/// `concepts` in the folder's order; each relation is its two ends' places, its type and the
/// document that states it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct SampleGraph<'a> {
    pub concepts: Vec<SampleConcept<'a>>,
    pub relations: Vec<(usize, usize, RelationType, &'a str)>,
}

/// How a row reads in the panel of one of its ends.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
enum Role {
    Needs,
    NeededBy,
    Contains,
    BelongsTo,
    Related,
}

impl Role {
    /// The roles of the far end, seen from where the relation starts and from where it ends.
    fn of(relation: RelationType) -> (Self, Self) {
        match relation {
            RelationType::Contains => (Self::Contains, Self::BelongsTo),
            RelationType::RelatedTo => (Self::Related, Self::Related),
            RelationType::DependsOn | RelationType::Describes | RelationType::IsA => {
                (Self::Needs, Self::NeededBy)
            }
        }
    }
}

impl<'a> SampleConcept<'a> {
    fn new(node: &'a SampleNode, members: usize) -> Self {
        Self {
            id: &node.concept.id,
            name: &node.concept.name,
            kind: node.concept.kind,
            summary: node
                .summary
                .as_deref()
                .map(str::trim)
                .filter(|summary| !summary.is_empty()),
            hub: false,
            links: 0,
            members,
            needs: Vec::new(),
            needed_by: Vec::new(),
            contains: Vec::new(),
            belongs_to: Vec::new(),
            related: Vec::new(),
        }
    }

    fn rows(&mut self, role: Role) -> &mut Vec<usize> {
        match role {
            Role::Needs => &mut self.needs,
            Role::NeededBy => &mut self.needed_by,
            Role::Contains => &mut self.contains,
            Role::BelongsTo => &mut self.belongs_to,
            Role::Related => &mut self.related,
        }
    }
}

/// The capabilities and elements under each concept, by the first parent stated of each. Concepts
/// that contain each other in a ring all hold the ring's count. O(N + E).
fn members_under(nodes: &[SampleNode], relations: &[SampleRelation]) -> Vec<usize> {
    let place: HashMap<&str, usize> = nodes
        .iter()
        .enumerate()
        .map(|(at, node)| (&*node.concept.id, at))
        .collect();
    let mut parent: Vec<Option<usize>> = vec![None; nodes.len()];
    let mut waiting = vec![0_usize; nodes.len()];
    for SampleRelation { relation, .. } in relations {
        if relation.relation_type != RelationType::Contains || relation.from == relation.to {
            continue;
        }
        let (Some(&from), Some(&to)) = (place.get(&*relation.from), place.get(&*relation.to))
        else {
            continue;
        };
        if let (Some(held @ None), Some(children)) = (parent.get_mut(to), waiting.get_mut(from)) {
            *held = Some(from);
            *children += 1;
        }
    }
    let counts = |node: &SampleNode| {
        matches!(
            node.concept.kind,
            ConceptKind::Capability | ConceptKind::Element
        )
    };
    let own: Vec<usize> = nodes.iter().map(|node| usize::from(counts(node))).collect();
    let mut total = own.clone();
    // Counts pass up from the concepts that contain nothing; what still waits is a ring.
    let mut ready: Vec<usize> = (0..nodes.len())
        .filter(|&at| waiting.get(at) == Some(&0))
        .collect();
    while let Some(at) = ready.pop() {
        let (Some(&Some(above)), Some(&count)) = (parent.get(at), total.get(at)) else {
            continue;
        };
        if let Some(total) = total.get_mut(above) {
            *total += count;
        }
        if let Some(children) = waiting.get_mut(above) {
            *children -= 1;
            if *children == 0 {
                ready.push(above);
            }
        }
    }
    let mut settled = vec![false; nodes.len()];
    for start in 0..nodes.len() {
        if waiting.get(start) == Some(&0) || settled.get(start) == Some(&true) {
            continue;
        }
        let ring: Vec<usize> = std::iter::successors(Some(start), |&at| {
            parent
                .get(at)
                .copied()
                .flatten()
                .filter(|&next| next != start)
        })
        .collect();
        let count = ring.iter().filter_map(|&at| total.get(at)).sum();
        for at in ring {
            if let (Some(total), Some(settled)) = (total.get_mut(at), settled.get_mut(at)) {
                *total = count;
                *settled = true;
            }
        }
    }
    total
        .into_iter()
        .zip(own)
        .map(|(total, own)| total - own)
        .collect()
}

/// The sample page's graph of a folder. O(N + E).
pub fn sample_graph<'a>(
    nodes: &'a [SampleNode],
    relations: &'a [SampleRelation],
) -> SampleGraph<'a> {
    let members = members_under(nodes, relations);
    let mut concepts: Vec<SampleConcept<'a>> = nodes
        .iter()
        .zip(members)
        .filter(|(node, _)| node.concept.kind != ConceptKind::Other)
        .map(|(node, members)| SampleConcept::new(node, members))
        .collect();
    let place: HashMap<&str, usize> = concepts
        .iter()
        .enumerate()
        .map(|(at, concept)| (concept.id, at))
        .collect();
    let drawn: Vec<(usize, usize, RelationType, &str)> = relations
        .iter()
        .filter(|stated| stated.relation.from != stated.relation.to)
        .filter_map(|stated| {
            let from = *place.get(&*stated.relation.from)?;
            let to = *place.get(&*stated.relation.to)?;
            Some((from, to, stated.relation.relation_type, &*stated.source))
        })
        .collect();

    // A panel lists what a concept states before what is stated of it, each neighbour once a role.
    let mut seen: HashSet<(usize, Role, usize)> = HashSet::with_capacity(drawn.len() * 2);
    let mut row = |at: usize, role: Role, neighbour: usize| {
        if seen.insert((at, role, neighbour))
            && let Some(concept) = concepts.get_mut(at)
        {
            concept.rows(role).push(neighbour);
        }
    };
    for &(from, to, relation, _) in &drawn {
        row(from, Role::of(relation).0, to);
    }
    for &(from, to, relation, _) in &drawn {
        row(to, Role::of(relation).1, from);
    }
    let mut incoming = vec![0_usize; concepts.len()];
    for &(from, to, _, _) in &drawn {
        for end in [from, to] {
            if let Some(concept) = concepts.get_mut(end) {
                concept.links += 1;
            }
        }
        if let Some(count) = incoming.get_mut(to) {
            *count += 1;
        }
    }
    let hub = concepts
        .iter_mut()
        .zip(incoming)
        .filter(|&(_, count)| count > 0)
        .max_by(|(one, count), (other, than)| {
            count
                .cmp(than)
                .then_with(|| utf16::compare(other.id, one.id))
        });
    if let Some((concept, _)) = hub {
        concept.hub = true;
    }
    SampleGraph {
        concepts,
        relations: drawn,
    }
}
