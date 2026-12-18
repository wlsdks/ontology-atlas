//! The domain links a graph's own `domain:` fields imply and the domain does not state back.

use std::collections::{HashMap, HashSet};

use crate::compiled_graph::NodeId;
use crate::query::graph_shape::GraphShape;

/// A domain that does not list a capability or element naming it.
#[derive(Debug, Clone, Copy)]
pub(crate) struct MissingLink {
    pub domain: NodeId,
    pub member: NodeId,
    /// The relation the domain would list it under.
    pub relation: &'static str,
}

/// Whether an element another node already holds through `elements:` or `contains:` still counts.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum HeldElements {
    /// Its domain need not list it: the `domain:` records membership, the holder states ownership.
    Skipped,
    Counted,
}

/// Which relation a domain links its member by: `capabilities` or `elements`.
fn relation_for(kind: &str) -> Option<&'static str> {
    match kind {
        "capability" => Some("capabilities"),
        "element" => Some("elements"),
        _ => None,
    }
}

/// The resolved edges a domain declares, indexed by relation, for as long as one question asks.
struct DeclaredLinks<'a, G> {
    graph: &'a G,
    by_source: HashMap<NodeId, HashSet<(&'static str, NodeId)>>,
}

impl<G: GraphShape> DeclaredLinks<'_, G> {
    fn has(&mut self, from: NodeId, to: NodeId, via: &'static str) -> bool {
        let graph = self.graph;
        self.by_source
            .entry(from)
            .or_insert_with(|| {
                graph
                    .leaving(from)
                    .iter()
                    .filter_map(|id| {
                        let link = graph.link(*id);
                        link.to.map(|target| (link.via, target))
                    })
                    .collect()
            })
            .contains(&(via, to))
    }
}

fn is_held(graph: &impl GraphShape, node: NodeId) -> bool {
    graph.arriving(node).iter().any(|id| {
        let via = graph.link(*id).via;
        via == "elements" || via == "contains"
    })
}

/// The links missing for capabilities and elements, of `kind` only when one is asked for, in slug
/// order of the member.
pub(crate) fn missing_domain_links(
    graph: &impl GraphShape,
    kind: Option<&str>,
    held_elements: HeldElements,
) -> Vec<MissingLink> {
    let mut links = DeclaredLinks {
        graph,
        by_source: HashMap::new(),
    };
    let mut missing = Vec::new();
    for member in graph.all_nodes() {
        let member_kind = graph.kind_of(member);
        let Some(relation) = relation_for(member_kind) else {
            continue;
        };
        if kind.is_some_and(|wanted| member_kind != wanted) {
            continue;
        }
        let Some(domain) = graph.domain_named_by(member) else {
            continue;
        };
        if held_elements == HeldElements::Skipped
            && member_kind == "element"
            && is_held(graph, member)
        {
            continue;
        }
        if links.has(domain, member, relation) || links.has(domain, member, "contains") {
            continue;
        }
        missing.push(MissingLink {
            domain,
            member,
            relation,
        });
    }
    missing
}
