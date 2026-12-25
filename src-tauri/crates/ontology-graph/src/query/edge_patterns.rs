//! The kinds of edge a graph has: what kind of node each leaves, by which relation, and what it
//! reaches.

use std::collections::HashMap;

use serde::Serialize;

use crate::compiled_graph::{CompiledGraph, Target};
use crate::query::edge_rows::name_reached;

const EXAMPLES_PER_PATTERN: usize = 3;

#[derive(Serialize, Clone)]
struct EdgeExample<'a> {
    from: &'a str,
    to: &'a str,
    #[serde(rename = "ref")]
    reference: &'a str,
}

/// A kind of edge: what kind of node it leaves, which relation it is, and what it reaches. A
/// `to_kind` of `external` or `unresolved` is an edge that reaches no node.
#[derive(Serialize, Clone)]
pub struct EdgePattern<'a> {
    #[serde(rename = "fromKind")]
    pub from_kind: &'a str,
    pub relation: &'static str,
    #[serde(rename = "toKind")]
    pub to_kind: &'a str,
    pub count: usize,
    resolved: usize,
    external: usize,
    unresolved: usize,
    examples: Vec<EdgeExample<'a>>,
}

impl EdgePattern<'_> {
    pub fn is(&self, from_kind: &str, relation: &str, to_kind: &str) -> bool {
        self.from_kind == from_kind && self.relation == relation && self.to_kind == to_kind
    }
}

/// Every kind of edge the graph has, with how many of each.
pub fn edge_patterns(graph: &CompiledGraph) -> Vec<EdgePattern<'_>> {
    let mut patterns: Vec<EdgePattern<'_>> = Vec::new();
    let mut at: HashMap<(&str, &str, &str), usize> = HashMap::new();
    for id in graph.edge_ids() {
        let edge = graph.edge(id);
        let from_kind = graph.node(edge.from).kind();
        let to_kind = match edge.target {
            Target::Node(node) => graph.node(node).kind(),
            Target::External => "external",
            Target::Unresolved => "unresolved",
        };
        let place = *at.entry((from_kind, edge.via, to_kind)).or_insert_with(|| {
            patterns.push(EdgePattern {
                from_kind,
                relation: edge.via,
                to_kind,
                count: 0,
                resolved: 0,
                external: 0,
                unresolved: 0,
                examples: Vec::new(),
            });
            patterns.len() - 1
        });
        let Some(pattern) = patterns.get_mut(place) else {
            continue;
        };
        pattern.count += 1;
        match edge.target {
            Target::Node(_) => pattern.resolved += 1,
            Target::External => pattern.external += 1,
            Target::Unresolved => pattern.unresolved += 1,
        }
        if pattern.examples.len() < EXAMPLES_PER_PATTERN {
            pattern.examples.push(EdgeExample {
                from: graph.node(edge.from).slug(),
                to: name_reached(graph, id),
                reference: &edge.reference,
            });
        }
    }
    patterns
}
