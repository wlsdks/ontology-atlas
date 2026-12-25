use super::census::count;
use super::graph::ConceptGraph;
use super::kinds::ConceptKind;
use super::positions::{ByPosition, Position};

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
pub(super) fn members(graph: &ConceptGraph<'_>, project: &str) -> ByPosition<bool> {
    let Some(project) = graph.project(project) else {
        return ByPosition::filled(graph.len(), false);
    };
    graph
        .concepts()
        .map(|(_, held)| held.projects.contains(&project))
        .collect()
}

/// The name its members carry, when `concept` is a project.
pub(super) fn project_at<'a>(graph: &ConceptGraph<'a>, concept: Position) -> Option<&'a str> {
    graph.concept(concept).id.strip_prefix("project:")
}

/// O(concepts + relations).
pub fn project_metrics(graph: &ConceptGraph<'_>, project: &str) -> ProjectMetrics {
    let mut metrics = ProjectMetrics::default();
    let belongs = members(graph, project);
    for (_, held) in graph.concepts().filter(|&(at, _)| belongs[at]) {
        match held.kind {
            ConceptKind::Domain => metrics.domains += 1,
            ConceptKind::Capability => metrics.capabilities += 1,
            ConceptKind::Element => metrics.elements += 1,
            _ => {}
        }
    }
    let drawn = |concept: Position| graph.concept(concept).kind.is_on_map();
    let mut reached = belongs.clone();
    for relation in graph.relations() {
        let (from, to) = (belongs[relation.from], belongs[relation.to]);
        metrics.relations += u32::from(from && to && drawn(relation.from) && drawn(relation.to));
        reached[relation.to] |= from;
        reached[relation.from] |= to;
    }
    metrics.documents = count(
        graph
            .concepts()
            .filter(|&(at, held)| held.kind == ConceptKind::Document && reached[at]),
    );
    metrics
}
