//! One domain or project opened on its own: what it holds and which relations leave it.

use answer_format::utf16;

use super::graph::{ConceptGraph, HeldRelation};
use super::index_tree::IndexTree;
use super::kinds::ConceptKind;
use super::positions::{ByPosition, Position};
use super::project_metrics::{members, project_at};

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct RealmLedger {
    pub elements: u32,
    pub capabilities: u32,
    pub domains: u32,
    pub descendants: u32,
    /// Steps from the realm to what it holds deepest.
    pub depth: u32,
    /// Every relation that leaves the realm, containment left out.
    pub boundary: u32,
    /// The first of them, by kind, then the names of their ends.
    pub crossings: Vec<Crossing>,
}

/// A relation with one end in the realm, by position in the folder's relations.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Crossing {
    pub relation: u32,
    /// The concept on the other side.
    pub outside: u32,
    /// Where a click goes: the domain around it, or itself.
    pub jump: u32,
}

/// The ledger of the realm `concept`, with its first `crossings` crossings; `None` when the index
/// lists no such concept. O(concepts + relations + crossings log crossings).
pub fn realm_ledger(
    graph: &ConceptGraph<'_>,
    index: &IndexTree,
    concept: u32,
    crossings: usize,
) -> Option<RealmLedger> {
    let root = graph
        .position_at(concept)
        .filter(|&position| index.lists(position))?;
    let mut ledger = RealmLedger::default();
    let mut inside = ByPosition::filled(graph.len(), false);
    inside[root] = true;
    let mut pending = vec![(root, 0)];
    while let Some((holder, depth)) = pending.pop() {
        for &child in index.children(holder) {
            inside[child] = true;
            ledger.depth = ledger.depth.max(depth + 1);
            pending.push((child, depth + 1));
        }
    }
    // The index draws what two projects share under one of them; both hold it.
    if let Some(project) = project_at(graph, root) {
        let belongs = members(graph, project);
        for (position, _) in graph.concepts() {
            inside[position] |= belongs[position] && index.lists(position);
        }
    }
    for (position, held) in graph.concepts() {
        if !inside[position] || position == root {
            continue;
        }
        ledger.descendants += 1;
        match held.kind {
            ConceptKind::Element => ledger.elements += 1,
            ConceptKind::Capability => ledger.capabilities += 1,
            ConceptKind::Domain => ledger.domains += 1,
            _ => {}
        }
    }
    let mut leaving: Vec<&HeldRelation> = graph
        .relations()
        .iter()
        .filter(|relation| {
            !relation.kind.is_containment() && inside[relation.from] != inside[relation.to]
        })
        .collect();
    ledger.boundary = u32::try_from(leaving.len()).unwrap_or(u32::MAX);
    let name = |concept: Position| graph.concept(concept).name;
    leaving.sort_by(|left, right| {
        left.kind
            .cmp(&right.kind)
            .then_with(|| utf16::compare(name(left.from), name(right.from)))
            .then_with(|| utf16::compare(name(left.to), name(right.to)))
            .then_with(|| utf16::compare(&id_text(graph, left), &id_text(graph, right)))
    });
    leaving.truncate(crossings);
    let nearest = nearest_domain_positions(graph);
    ledger.crossings = leaving
        .into_iter()
        .map(|relation| {
            let outside = if inside[relation.from] {
                relation.to
            } else {
                relation.from
            };
            Crossing {
                relation: relation.listed_at,
                outside: outside.number(),
                jump: nearest[outside].unwrap_or(outside).number(),
            }
        })
        .collect();
    Some(ledger)
}

/// `<from>--<kind>--><to>`, the id a screen gives a relation.
fn id_text(graph: &ConceptGraph<'_>, relation: &HeldRelation) -> String {
    let id = |concept: Position| graph.concept(concept).id;
    format!(
        "{}--{}-->{}",
        id(relation.from),
        relation.kind.name(),
        id(relation.to)
    )
}

/// The domain each concept sits in, itself for a domain, by position. O(concepts).
pub fn nearest_domains(graph: &ConceptGraph<'_>) -> Vec<Option<u32>> {
    nearest_domain_positions(graph)
        .iter()
        .map(|(_, domain)| domain.map(Position::number))
        .collect()
}

fn nearest_domain_positions(graph: &ConceptGraph<'_>) -> ByPosition<Option<Position>> {
    let mut nearest = ByPosition::filled(graph.len(), None);
    let mut answered = ByPosition::filled(graph.len(), false);
    let mut path = Vec::new();
    for (start, _) in graph.concepts() {
        let mut current = Some(start);
        // Marked on the way up, so a circle without a domain ends where it began, with none.
        while let Some(position) = current.filter(|&position| !answered[position]) {
            answered[position] = true;
            path.push(position);
            if graph.concept(position).kind == ConceptKind::Domain {
                nearest[position] = Some(position);
                current = Some(position);
                break;
            }
            current = graph.container(position);
        }
        let domain = current.and_then(|position| nearest[position]);
        for position in path.drain(..) {
            nearest[position] = domain;
        }
    }
    nearest
}
