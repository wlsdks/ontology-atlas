//! The most connected nodes of a graph or of a part of it.

use serde::Serialize;

use crate::compiled_graph::{CompiledGraph, NodeId};
use crate::query::node_summary::NodeSummary;

/// A node as the hub lists and the node scans show it: the summary and its total degree.
#[derive(Serialize)]
pub struct DegreeRow<'a> {
    #[serde(flatten)]
    summary: NodeSummary<'a>,
    degree: u32,
}

impl<'a> DegreeRow<'a> {
    pub fn of(graph: &'a CompiledGraph, id: NodeId) -> Self {
        Self {
            summary: NodeSummary::of(graph, id),
            degree: graph.node(id).degree(),
        }
    }
}

/// The `limit` most connected of `nodes`: by total degree, then by incoming degree, then by slug.
pub fn top_hubs_among(
    graph: &CompiledGraph,
    nodes: impl IntoIterator<Item = NodeId>,
    limit: usize,
) -> Vec<DegreeRow<'_>> {
    top_hub_ids_among(graph, nodes, limit)
        .into_iter()
        .map(|id| DegreeRow::of(graph, id))
        .collect()
}

/// The nodes `top_hubs_among` lists, as ids.
pub fn top_hub_ids_among(
    graph: &CompiledGraph,
    nodes: impl IntoIterator<Item = NodeId>,
    limit: usize,
) -> Vec<NodeId> {
    let mut nodes: Vec<NodeId> = nodes.into_iter().collect();
    nodes.sort_by(|left, right| {
        let (left_node, right_node) = (graph.node(*left), graph.node(*right));
        right_node
            .degree()
            .cmp(&left_node.degree())
            .then_with(|| right_node.in_degree.cmp(&left_node.in_degree))
            .then_with(|| left.cmp(right))
    });
    nodes.truncate(limit);
    nodes
}

/// The `limit` most connected nodes of the graph.
pub fn top_hubs(graph: &CompiledGraph, limit: usize) -> Vec<DegreeRow<'_>> {
    top_hubs_among(graph, graph.node_ids(), limit)
}

/// The ids of the `limit` most connected nodes of the graph.
pub fn top_hub_ids(graph: &CompiledGraph, limit: usize) -> Vec<NodeId> {
    top_hub_ids_among(graph, graph.node_ids(), limit)
}
