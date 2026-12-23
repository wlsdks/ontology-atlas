use super::census::count;
use super::graph::ConceptGraph;
use super::kinds::ConceptKind;
use super::slots::{BySlot, Slot};

/// What one project holds.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct ProjectMetrics {
    pub domains: u32,
    pub capabilities: u32,
    pub elements: u32,
    /// Documents in the project, or one relation away from a concept in it.
    pub documents: u32,
    /// Relations the map draws with both ends in the project.
    pub relations: u32,
}

/// Which concepts belong to `project`, through any number of steps and whoever else holds them
/// (the specification's §4). O(concepts).
pub(super) fn members(graph: &ConceptGraph, project: &str) -> BySlot<bool> {
    let mut belongs = BySlot::filled(graph.slot_count(), false);
    for &slot in graph.concepts() {
        belongs[slot] = graph
            .concept(slot)
            .projects
            .iter()
            .any(|id| **id == *project);
    }
    belongs
}

/// The name its members carry, when the concept at `slot` is a project.
pub(super) fn project_at(graph: &ConceptGraph, slot: Slot) -> Option<&str> {
    graph.concept(slot).id.strip_prefix("project:")
}

/// O(concepts + relations).
pub fn project_metrics(graph: &ConceptGraph, project: &str) -> ProjectMetrics {
    let mut metrics = ProjectMetrics::default();
    let belongs = members(graph, project);
    for &slot in graph.concepts().iter().filter(|&&slot| belongs[slot]) {
        match graph.concept(slot).kind {
            ConceptKind::Domain => metrics.domains += 1,
            ConceptKind::Capability => metrics.capabilities += 1,
            ConceptKind::Element => metrics.elements += 1,
            _ => {}
        }
    }
    let drawn = |slot: Slot| graph.concept(slot).kind.is_on_map();
    let mut reached = belongs.clone();
    for relation in graph.relations() {
        let (from, to) = (belongs[relation.from], belongs[relation.to]);
        metrics.relations += u32::from(from && to && drawn(relation.from) && drawn(relation.to));
        reached[relation.to] |= from;
        reached[relation.from] |= to;
    }
    let document = |slot: Slot| graph.concept(slot).kind == ConceptKind::Document;
    metrics.documents = count(
        graph
            .concepts()
            .iter()
            .filter(|&&slot| document(slot) && reached[slot]),
    );
    metrics
}
