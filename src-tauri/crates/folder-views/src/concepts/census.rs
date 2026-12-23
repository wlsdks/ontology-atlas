//! How many concepts each domain or project holds, and how many the map draws.

use std::cmp::Reverse;

use super::graph::ConceptGraph;
use super::kinds::ConceptKind;
use super::project_metrics::{project_at, project_metrics};
use super::slots::{BySlot, Slot};
use crate::name_order::NameOrder;

/// The one count behind every "N concepts, M relations".
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct MapCensus {
    pub concepts: u32,
    pub relations: u32,
}

/// O(concepts + relations).
pub fn map_census(graph: &ConceptGraph) -> MapCensus {
    let drawn = |slot: Slot| {
        let concept = graph.concept(slot);
        concept.position.is_some() && concept.kind.is_on_map()
    };
    MapCensus {
        concepts: count(graph.concepts().iter().filter(|&&slot| drawn(slot))),
        relations: count(
            graph
                .relations()
                .iter()
                .filter(|relation| drawn(relation.from) && drawn(relation.to)),
        ),
    }
}

pub(crate) fn count<T>(items: impl Iterator<Item = T>) -> u32 {
    items.fold(0, |count, _| count + 1)
}

/// What one concept holds through any number of steps, itself left out.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CensusRow {
    pub concept: u32,
    pub domains: u32,
    pub capabilities: u32,
    pub elements: u32,
}

impl CensusRow {
    pub fn total(&self) -> u32 {
        self.domains + self.capabilities + self.elements
    }
}

#[derive(Debug, Clone, Copy, Default)]
struct Holding {
    domains: u32,
    capabilities: u32,
    elements: u32,
}

impl Holding {
    fn of(kind: ConceptKind) -> Self {
        Self {
            domains: u32::from(kind == ConceptKind::Domain),
            capabilities: u32::from(kind == ConceptKind::Capability),
            elements: u32::from(kind == ConceptKind::Element),
        }
    }

    fn add(&mut self, other: Self) {
        self.domains += other.domains;
        self.capabilities += other.capabilities;
        self.elements += other.elements;
    }
}

/// The concepts of `kinds`, the fullest first, then by name. A project holds every concept that
/// belongs to it, whichever other project holds it too. O(concepts + rows log rows), and O(concepts
/// + relations) per project.
pub fn domain_census(
    graph: &ConceptGraph,
    names: NameOrder,
    kinds: &[ConceptKind],
) -> Vec<CensusRow> {
    let holdings = holdings(graph);
    let mut rows: Vec<(Slot, CensusRow)> = graph
        .concepts()
        .iter()
        .zip(0..)
        .filter_map(|(&slot, concept)| {
            let kind = graph.concept(slot).kind;
            kinds.contains(&kind).then(|| {
                let own = Holding::of(kind);
                let (holding, itself) = match project_at(graph, slot) {
                    Some(project) => {
                        let held = project_metrics(graph, project);
                        let holding = Holding {
                            domains: held.domains,
                            capabilities: held.capabilities,
                            elements: held.elements,
                        };
                        // Another note can give a project's address another kind, outside itself.
                        let belongs = graph
                            .concept(slot)
                            .projects
                            .iter()
                            .any(|id| **id == *project);
                        (holding, if belongs { own } else { Holding::default() })
                    }
                    None => (holdings[slot], own),
                };
                let row = CensusRow {
                    concept,
                    domains: holding.domains - itself.domains,
                    capabilities: holding.capabilities - itself.capabilities,
                    elements: holding.elements - itself.elements,
                };
                (slot, row)
            })
        })
        .collect();
    names.sort_between(
        &mut rows,
        |(_, row)| Reverse(row.total()),
        |(slot, _)| &graph.concept(slot).name,
        |(_, row)| row.concept,
    );
    rows.into_iter().map(|(_, row)| row).collect()
}

/// What each concept holds, itself included: leaves hand their counts up, and the concepts of a
/// circle each hold the whole circle.
fn holdings(graph: &ConceptGraph) -> BySlot<Holding> {
    let mut holdings = BySlot::filled(graph.slot_count(), Holding::default());
    let mut waiting: BySlot<u32> = BySlot::filled(graph.slot_count(), 0);
    for &slot in graph.concepts() {
        holdings[slot] = Holding::of(graph.concept(slot).kind);
        waiting[slot] = count(graph.contained(slot).iter());
    }
    for &leaf in graph.concepts() {
        if !graph.contained(leaf).is_empty() {
            continue;
        }
        let mut done = leaf;
        while let Some(parent) = graph.container(done) {
            let holding = holdings[done];
            holdings[parent].add(holding);
            waiting[parent] -= 1;
            if waiting[parent] > 0 {
                break;
            }
            done = parent;
        }
    }
    for &start in graph.concepts() {
        if waiting[start] == 0 {
            continue;
        }
        let mut whole = Holding::default();
        let mut circle = Vec::new();
        let mut current = Some(start);
        while let Some(member) = current.filter(|&member| waiting[member] > 0) {
            waiting[member] = 0;
            whole.add(holdings[member]);
            circle.push(member);
            current = graph.container(member);
        }
        for member in circle {
            holdings[member] = whole;
        }
    }
    holdings
}

/// The capabilities a concept holds, the nearest first. O(what it holds).
pub fn capabilities_under(graph: &ConceptGraph, concept: u32) -> Vec<u32> {
    let Some(start) = graph.slot_at(concept) else {
        return Vec::new();
    };
    let mut found = Vec::new();
    let mut level = vec![start];
    // Every concept has one container, so only the start can be met again, on a circle.
    while !level.is_empty() {
        level = level
            .iter()
            .flat_map(|&slot| graph.contained(slot))
            .copied()
            .filter(|&slot| slot != start)
            .collect();
        found.extend(
            level
                .iter()
                .map(|&slot| graph.concept(slot))
                .filter(|held| held.kind == ConceptKind::Capability)
                .filter_map(|held| held.position),
        );
    }
    found
}

/// How many relations touch each concept, by position; one from a concept to itself counts once.
/// O(concepts + relations).
pub fn degrees(graph: &ConceptGraph) -> Vec<u32> {
    let mut degrees: BySlot<u32> = BySlot::filled(graph.slot_count(), 0);
    for relation in graph.relations() {
        degrees[relation.from] += 1;
        if relation.to != relation.from {
            degrees[relation.to] += 1;
        }
    }
    graph.concepts().iter().map(|&slot| degrees[slot]).collect()
}
