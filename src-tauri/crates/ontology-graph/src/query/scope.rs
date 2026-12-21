//! A scope is a node and everything it holds, and the edges that start inside it are told apart
//! by where they end: in the scope, outside it, in code no node has, or nowhere.

use serde::Serialize;

use crate::compiled_graph::{CompiledGraph, EdgeId, NodeId, Target};
use crate::query::containment_steps::children;
use crate::query::edge_rows::CompiledEdge;
use crate::query::name_counts::sorted_counts;
use crate::query::node_mask::NodeMask;
use crate::query::node_summary::NodeSummary;

/// The nodes a root holds, itself included, in the order of the graph.
pub struct Scope {
    pub nodes: Vec<NodeId>,
    mask: NodeMask,
}

impl Scope {
    /// Every node that any of `roots` holds, directly or through what it holds.
    pub fn holding(graph: &CompiledGraph, roots: &[NodeId]) -> Self {
        let mut mask = NodeMask::empty(graph);
        let mut queue: Vec<NodeId> = Vec::new();
        for &root in roots {
            if mask.insert(root) {
                queue.push(root);
            }
        }
        let mut head = 0;
        while let Some(&current) = queue.get(head) {
            head += 1;
            for step in children(graph, current) {
                if mask.insert(step.next) {
                    queue.push(step.next);
                }
            }
        }
        queue.sort_unstable();
        Self { nodes: queue, mask }
    }

    pub fn of(graph: &CompiledGraph, root: NodeId) -> Self {
        Self::holding(graph, &[root])
    }

    /// Every node of the graph.
    pub fn everything(graph: &CompiledGraph) -> Self {
        let nodes: Vec<NodeId> = graph.node_ids().collect();
        Self {
            mask: NodeMask::of(graph, nodes.iter().copied()),
            nodes,
        }
    }

    /// The nodes of this scope of one kind, in the order of the graph.
    pub fn of_kind(&self, graph: &CompiledGraph, kind: &str) -> Vec<NodeId> {
        self.nodes
            .iter()
            .copied()
            .filter(|&node| graph.node(node).kind() == kind)
            .collect()
    }

    pub fn contains(&self, node: NodeId) -> bool {
        self.mask.contains(node)
    }
}

/// Where the edges that start in a scope end.
pub struct ScopeEdges {
    pub internal: Vec<EdgeId>,
    pub boundary: Vec<EdgeId>,
    pub external: Vec<EdgeId>,
    pub unresolved: Vec<EdgeId>,
}

impl ScopeEdges {
    pub fn of(graph: &CompiledGraph, scope: &Scope) -> Self {
        let mut edges = Self {
            internal: Vec::new(),
            boundary: Vec::new(),
            external: Vec::new(),
            unresolved: Vec::new(),
        };
        for &node in &scope.nodes {
            for &id in graph.outgoing(node) {
                match graph.edge(id).target {
                    Target::Node(to) if scope.contains(to) => edges.internal.push(id),
                    Target::Node(_) => edges.boundary.push(id),
                    Target::External => edges.external.push(id),
                    Target::Unresolved => edges.unresolved.push(id),
                }
            }
        }
        for list in [
            &mut edges.internal,
            &mut edges.boundary,
            &mut edges.external,
            &mut edges.unresolved,
        ] {
            list.sort_unstable();
        }
        edges
    }
}

#[expect(
    clippy::struct_field_names,
    reason = "each name reads clearly where it is used; dropping the shared part makes it vaguer"
)]
/// The counts a scope's summary writes: its edges by where they end.
#[derive(Serialize, Clone)]
pub struct EdgeCounts {
    #[serde(rename = "internalEdges")]
    internal_edges: usize,
    #[serde(rename = "boundaryEdges")]
    boundary_edges: usize,
    #[serde(rename = "externalEdges")]
    external_edges: usize,
    #[serde(rename = "unresolvedEdges")]
    unresolved_edges: usize,
}

impl EdgeCounts {
    pub fn of(edges: &ScopeEdges) -> Self {
        Self {
            internal_edges: edges.internal.len(),
            boundary_edges: edges.boundary.len(),
            external_edges: edges.external.len(),
            unresolved_edges: edges.unresolved.len(),
        }
    }
}

/// Where an edge that starts in a scope ends.
fn end_of(graph: &CompiledGraph, id: EdgeId, scope: &Scope) -> &'static str {
    match graph.edge(id).target {
        Target::Node(to) if scope.contains(to) => "internal",
        Target::External => "external",
        Target::Node(_) => "boundary",
        Target::Unresolved => "unresolved",
    }
}

#[derive(Serialize)]
struct ScopeEdge<'a> {
    #[serde(flatten)]
    edge: CompiledEdge<'a>,
    #[serde(rename = "fromNode")]
    from_node: NodeSummary<'a>,
    #[serde(rename = "toNode")]
    to_node: Option<NodeSummary<'a>>,
    #[serde(rename = "toScope")]
    to_scope: &'static str,
}

/// A kind of edge of a scope: how many, by relation, and the first `limit`.
#[derive(Serialize)]
pub struct ScopeEdgeGroup<'a> {
    total: usize,
    #[serde(rename = "byRelation")]
    by_relation: indexmap::IndexMap<String, usize>,
    limited: bool,
    edges: Vec<ScopeEdge<'a>>,
}

impl<'a> ScopeEdgeGroup<'a> {
    pub fn of(graph: &'a CompiledGraph, ids: &[EdgeId], scope: &Scope, limit: usize) -> Self {
        Self {
            total: ids.len(),
            by_relation: sorted_counts(ids.iter().map(|&id| graph.edge(id).via)),
            limited: ids.len() > limit,
            edges: ids
                .iter()
                .take(limit)
                .map(|&id| ScopeEdge {
                    edge: CompiledEdge::of(graph, id),
                    from_node: NodeSummary::of(graph, graph.edge(id).from),
                    to_node: graph.edge(id).to().map(|to| NodeSummary::of(graph, to)),
                    to_scope: end_of(graph, id, scope),
                })
                .collect(),
        }
    }
}
