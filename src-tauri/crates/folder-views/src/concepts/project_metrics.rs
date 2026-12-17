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
    /// Relations with both ends in the project.
    pub relations: u32,
}

/// O(concepts + relations).
pub fn project_metrics(graph: &ConceptGraph, project: &str) -> ProjectMetrics {
    let mut metrics = ProjectMetrics::default();
    let mut belongs = BySlot::filled(graph.slot_count(), false);
    for &slot in graph.concepts() {
        let concept = graph.concept(slot);
        if !concept.projects.iter().any(|id| **id == *project) {
            continue;
        }
        belongs[slot] = true;
        match concept.kind {
            ConceptKind::Domain => metrics.domains += 1,
            ConceptKind::Capability => metrics.capabilities += 1,
            ConceptKind::Element => metrics.elements += 1,
            _ => {}
        }
    }
    let mut reached = belongs.clone();
    for relation in graph.relations() {
        let (from, to) = (belongs[relation.from], belongs[relation.to]);
        metrics.relations += u32::from(from && to);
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
