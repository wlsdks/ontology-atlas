//! What the checks of a graph's health read of it: its nodes by place, the links between them and
//! the domain each node names. [`CompiledGraph`] has this shape, and so has the graph the app reads
//! off the notes it holds ([`crate::note_graph::NoteGraph`]), so one search answers for both.

use crate::compiled_graph::{CompiledGraph, EdgeId, NodeId};
use crate::query::domain_lookup::named_domain;

/// An edge without its text: where it starts, the node it reaches when one has the name, and the
/// relation it carries.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Link {
    pub from: NodeId,
    pub to: Option<NodeId>,
    pub via: &'static str,
}

/// A graph whose nodes are in slug order, so a lower [`NodeId`] is an earlier slug.
pub(crate) trait GraphShape {
    fn node_count(&self) -> usize;
    fn slug_of(&self, node: NodeId) -> &str;
    fn kind_of(&self, node: NodeId) -> &str;
    /// The node the `domain:` of `node` names, whatever its kind.
    fn domain_named_by(&self, node: NodeId) -> Option<NodeId>;
    fn link_count(&self) -> usize;
    fn link(&self, edge: EdgeId) -> Link;
    /// The edges `node` declares, in edge order.
    fn leaving(&self, node: NodeId) -> &[EdgeId];
    /// The edges that reach `node`, in edge order.
    fn arriving(&self, node: NodeId) -> &[EdgeId];

    fn all_nodes(&self) -> impl Iterator<Item = NodeId> {
        (0..self.node_count()).map(NodeId::from_index)
    }

    fn links(&self) -> impl Iterator<Item = Link> {
        (0..self.link_count()).map(|index| self.link(EdgeId::from_index(index)))
    }
}

impl GraphShape for CompiledGraph {
    fn node_count(&self) -> usize {
        self.nodes().len()
    }

    fn slug_of(&self, node: NodeId) -> &str {
        self.node(node).slug()
    }

    fn kind_of(&self, node: NodeId) -> &str {
        self.node(node).kind()
    }

    fn domain_named_by(&self, node: NodeId) -> Option<NodeId> {
        named_domain(self, node)
    }

    fn link_count(&self) -> usize {
        self.edges().len()
    }

    fn link(&self, edge: EdgeId) -> Link {
        let edge = self.edge(edge);
        Link {
            from: edge.from,
            to: edge.to(),
            via: edge.via,
        }
    }

    fn leaving(&self, node: NodeId) -> &[EdgeId] {
        self.outgoing(node)
    }

    fn arriving(&self, node: NodeId) -> &[EdgeId] {
        self.incoming(node)
    }
}
