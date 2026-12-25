//! How many concepts each domain or project holds, and how many the map draws.

use std::cmp::Reverse;

use super::graph::ConceptGraph;
use super::kinds::ConceptKind;
use super::positions::{ByPosition, Position};
use super::project_metrics::{project_at, project_metrics};
use crate::name_order::NameOrder;

/// The one count behind every "N concepts, M relations".
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct MapCensus {
    pub concepts: u32,
    pub relations: u32,
}

/// O(concepts + relations).
pub fn map_census(graph: &ConceptGraph<'_>) -> MapCensus {
    let drawn = |concept: Position| graph.concept(concept).kind.is_on_map();
    MapCensus {
        concepts: count(graph.concepts().filter(|(_, held)| held.kind.is_on_map())),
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
    graph: &ConceptGraph<'_>,
    names: NameOrder,
    kinds: &[ConceptKind],
) -> Vec<CensusRow> {
    let holdings = holdings(graph);
    let mut rows: Vec<(Position, CensusRow)> = graph
        .concepts()
        .filter(|(_, held)| kinds.contains(&held.kind))
        .map(|(position, held)| {
            let own = Holding::of(held.kind);
            let (holding, itself) = match project_at(graph, position) {
                Some(project) => {
                    let metrics = project_metrics(graph, project);
                    let holding = Holding {
                        domains: metrics.domains,
                        capabilities: metrics.capabilities,
                        elements: metrics.elements,
                    };
                    // Another note can give a project's address another kind, outside itself.
                    let belongs = graph
                        .project(project)
                        .is_some_and(|number| held.projects.contains(&number));
                    (holding, if belongs { own } else { Holding::default() })
                }
                None => (holdings[position], own),
            };
            let row = CensusRow {
                concept: position.number(),
                domains: holding.domains - itself.domains,
                capabilities: holding.capabilities - itself.capabilities,
                elements: holding.elements - itself.elements,
            };
            (position, row)
        })
        .collect();
    names.sort_between(
        &mut rows,
        |(_, row)| Reverse(row.total()),
        |(position, _)| graph.concept(position).name,
        |(position, _)| position,
    );
    rows.into_iter().map(|(_, row)| row).collect()
}

/// What each concept holds, itself included: leaves hand their counts up, and the concepts of a
/// circle each hold the whole circle.
fn holdings(graph: &ConceptGraph<'_>) -> ByPosition<Holding> {
    let mut holdings: ByPosition<Holding> = graph
        .concepts()
        .map(|(_, held)| Holding::of(held.kind))
        .collect();
    let mut waiting: ByPosition<u32> = graph
        .concepts()
        .map(|(position, _)| count(graph.contained(position).iter()))
        .collect();
    for (leaf, _) in graph.concepts() {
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
    for (start, _) in graph.concepts() {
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
pub fn capabilities_under(graph: &ConceptGraph<'_>, concept: u32) -> Vec<u32> {
    let Some(start) = graph.position_at(concept) else {
        return Vec::new();
    };
    let mut found = Vec::new();
    let mut level = vec![start];
    // Every concept has one container, so only the start can be met again, on a circle.
    while !level.is_empty() {
        level = level
            .iter()
            .flat_map(|&holder| graph.contained(holder))
            .copied()
            .filter(|&held| held != start)
            .collect();
        found.extend(
            level
                .iter()
                .filter(|&&held| graph.concept(held).kind == ConceptKind::Capability)
                .map(|held| held.number()),
        );
    }
    found
}
