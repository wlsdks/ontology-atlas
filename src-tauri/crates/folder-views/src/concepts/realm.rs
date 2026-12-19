//! One domain or project opened on its own: what it holds and which relations leave it.

use answer_format::utf16;

use super::graph::{ConceptGraph, HeldRelation};
use super::index_tree::IndexTree;
use super::kinds::ConceptKind;
use super::project_metrics::{members, project_at};
use super::slots::{BySlot, Slot};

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
    graph: &ConceptGraph,
    index: &IndexTree,
    concept: u32,
    crossings: usize,
) -> Option<RealmLedger> {
    let root = graph.slot_at(concept).filter(|&slot| index.lists(slot))?;
    let mut ledger = RealmLedger::default();
    let mut inside = BySlot::filled(graph.slot_count(), false);
    inside[root] = true;
    let mut pending = vec![(root, 0)];
    while let Some((slot, depth)) = pending.pop() {
        for &child in index.children(slot) {
            inside[child] = true;
            ledger.depth = ledger.depth.max(depth + 1);
            pending.push((child, depth + 1));
        }
    }
    // The index draws what two projects share under one of them; both hold it.
    if let Some(project) = project_at(graph, root) {
        let belongs = members(graph, project);
        for &slot in graph.concepts() {
            inside[slot] |= belongs[slot] && index.lists(slot);
        }
    }
    for &slot in graph.concepts() {
        if !inside[slot] || slot == root {
            continue;
        }
        ledger.descendants += 1;
        match graph.concept(slot).kind {
            ConceptKind::Element => ledger.elements += 1,
            ConceptKind::Capability => ledger.capabilities += 1,
            ConceptKind::Domain => ledger.domains += 1,
            _ => {}
        }
    }
    let listed = |slot: Slot| graph.position(slot).is_some();
    let mut leaving: Vec<(u32, &HeldRelation)> = (0..)
        .zip(graph.relations())
        .filter(|(_, relation)| {
            !relation.kind.is_containment()
                && inside[relation.from] != inside[relation.to]
                && listed(relation.from)
                && listed(relation.to)
        })
        .collect();
    ledger.boundary = u32::try_from(leaving.len()).unwrap_or(u32::MAX);
    let name = |slot: Slot| &*graph.concept(slot).name;
    leaving.sort_by(|(_, left), (_, right)| {
        left.kind
            .cmp(&right.kind)
            .then_with(|| utf16::compare(name(left.from), name(right.from)))
            .then_with(|| utf16::compare(name(left.to), name(right.to)))
            .then_with(|| utf16::compare(&id_text(graph, left), &id_text(graph, right)))
    });
    leaving.truncate(crossings);
    let nearest = nearest_domain_slots(graph);
    ledger.crossings = leaving
        .into_iter()
        .filter_map(|(position, relation)| {
            let outside = if inside[relation.from] {
                relation.to
            } else {
                relation.from
            };
            Some(Crossing {
                relation: position,
                outside: graph.position(outside)?,
                jump: graph.position(nearest[outside].unwrap_or(outside))?,
            })
        })
        .collect();
    Some(ledger)
}

/// `<from>--<kind>--><to>`, the id a screen gives a relation.
fn id_text(graph: &ConceptGraph, relation: &HeldRelation) -> String {
    let id = |slot: Slot| &*graph.concept(slot).id;
    format!(
        "{}--{}-->{}",
        id(relation.from),
        relation.kind.name(),
        id(relation.to)
    )
}

/// The domain each concept sits in, itself for a domain, by position. O(concepts).
pub fn nearest_domains(graph: &ConceptGraph) -> Vec<Option<u32>> {
    let nearest = nearest_domain_slots(graph);
    graph
        .concepts()
        .iter()
        .map(|&slot| nearest[slot].and_then(|domain| graph.position(domain)))
        .collect()
}

fn nearest_domain_slots(graph: &ConceptGraph) -> BySlot<Option<Slot>> {
    let mut nearest = BySlot::filled(graph.slot_count(), None);
    let mut answered = BySlot::filled(graph.slot_count(), false);
    let mut path = Vec::new();
    for &start in graph.concepts() {
        let mut current = Some(start);
        // Marked on the way up, so a circle without a domain ends where it began, with none.
        while let Some(slot) = current.filter(|&slot| !answered[slot]) {
            answered[slot] = true;
            path.push(slot);
            if graph.concept(slot).kind == ConceptKind::Domain {
                nearest[slot] = Some(slot);
                current = Some(slot);
                break;
            }
            current = graph.container(slot);
        }
        let domain = current.and_then(|slot| nearest[slot]);
        for slot in path.drain(..) {
            nearest[slot] = domain;
        }
    }
    nearest
}
