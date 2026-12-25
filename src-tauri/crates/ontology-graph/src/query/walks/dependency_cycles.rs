//! `cycles`: whether dependencies loop. It reads the `dependencies` relation unless the call names
//! others.
//!
//! Every cycle lies inside one strongly connected component, so the search first finds the
//! components in one pass over the edges and then looks only inside those that can hold a cycle,
//! along the edges that stay in them: an acyclic graph answers exactly without one state expanded.
//! Inside a component the search is Johnson's minimum-vertex rule: each simple cycle is found
//! once, from its lowest-ranked node, up to `maxHops` edges long. Its recursion is as deep as the
//! path it is extending, which `maxHops` caps at twenty, and the whole search spends a budget of
//! expanded states that it reports when it runs out. A state costs no more than the path is long
//! plus the states it opens, whatever the degree of its node, so the budget bounds the work.
//! A caller that only counts may leave out the steps that cannot close in time ([`CycleBounds`]).

use answer_format::collation::compare_text;
use serde::Serialize;

use crate::compiled_graph::{CompiledGraph, EdgeId, NodeId};
use crate::query::edge_rows::CompiledEdge;
use crate::query::graph_shape::GraphShape;
use crate::query::node_mask::NodeMask;
use crate::query::node_summary::{NodeSummary, summaries};
use crate::query::operation_defaults::{CYCLES_LIMIT, CYCLES_MAX_HOPS, CYCLES_SEARCH_BUDGET};
use crate::query::query_error::QueryError;
use crate::query::relation_set::{RelationSet, allowed};
use crate::query::request::{DEPTH_MAX, QueryRequest};
use crate::query::walks::strong_components::strong_components;
use crate::query::wanted_rows::WantedRows;

/// A loop of dependencies, rotated to start at its lowest node and closed by repeating it.
pub struct DependencyCycle {
    /// The nodes around the loop, the first again at the end.
    pub nodes: Vec<NodeId>,
    /// The edge that leaves each node but the last.
    pub edges: Vec<EdgeId>,
    /// The nodes' slugs joined by `->`, which names the cycle.
    pub key: String,
    sort_key: String,
}

/// The cycle rotated to start at its lowest slug, closed by repeating that slug.
fn normalized(graph: &impl GraphShape, nodes: &[NodeId], edges: &[EdgeId]) -> DependencyCycle {
    let mut start = 0;
    for (index, node) in nodes.iter().enumerate().skip(1) {
        let lowest = nodes.get(start).copied().unwrap_or(*node);
        if *node < lowest {
            start = index;
        }
    }
    let mut rotated: Vec<NodeId> = nodes.get(start..).unwrap_or_default().to_vec();
    rotated.extend_from_slice(nodes.get(..start).unwrap_or_default());
    let mut rotated_edges: Vec<EdgeId> = edges.get(start..).unwrap_or_default().to_vec();
    rotated_edges.extend_from_slice(edges.get(..start).unwrap_or_default());
    let slugs: Vec<&str> = rotated.iter().map(|node| graph.slug_of(*node)).collect();
    let key = slugs.join("->");
    let mut closed = rotated;
    if let Some(first) = closed.first().copied() {
        closed.push(first);
    }
    let sort_key = closed
        .iter()
        .map(|node| graph.slug_of(*node))
        .collect::<Vec<_>>()
        .join("\0");
    DependencyCycle {
        nodes: closed,
        edges: rotated_edges,
        key,
        sort_key,
    }
}

/// A step of the search: the node an edge leads to, and the edge.
type Step = (NodeId, EdgeId);

/// How far each node is from the start of the search it is in, against the edges: a step whose way
/// back would pass the longest cycle asked for closes nothing.
struct WayBack {
    predecessors: Vec<Vec<NodeId>>,
    /// Steps back to the current start, 0 where there is no way back within the bound.
    steps: Vec<usize>,
    reached: Vec<NodeId>,
}

impl WayBack {
    fn new(successors: &[Vec<Step>]) -> Self {
        let mut predecessors = vec![Vec::new(); successors.len()];
        for (from, steps) in successors.iter().enumerate() {
            for (to, _) in steps {
                if let Some(list) = predecessors.get_mut(to.index()) {
                    list.push(NodeId::from_index(from));
                }
            }
        }
        Self {
            predecessors,
            steps: vec![0; successors.len()],
            reached: Vec::new(),
        }
    }

    /// Measures the way back to `start` through the nodes above it, at most `max_depth` steps.
    fn measure(&mut self, start: NodeId, max_depth: usize) {
        for node in self.reached.drain(..) {
            if let Some(steps) = self.steps.get_mut(node.index()) {
                *steps = 0;
            }
        }
        let mut frontier = vec![start];
        for depth in 1..=max_depth {
            let mut next = Vec::new();
            for node in frontier {
                for &previous in self.predecessors.get(node.index()).into_iter().flatten() {
                    if previous <= start {
                        continue;
                    }
                    if let Some(steps) = self.steps.get_mut(previous.index())
                        && *steps == 0
                    {
                        *steps = depth;
                        next.push(previous);
                    }
                }
            }
            if next.is_empty() {
                break;
            }
            self.reached.extend_from_slice(&next);
            frontier = next;
        }
    }

    /// Whether a path of `length` nodes that goes on to `node` can still close within `max_depth`.
    fn closes(&self, node: NodeId, length: usize, max_depth: usize) -> bool {
        self.steps
            .get(node.index())
            .is_some_and(|&steps| steps > 0 && length + steps <= max_depth)
    }
}

struct CycleSearch<'a, 'n, G> {
    graph: &'a G,
    /// Each node's steps that stay in its component, one per node they lead to, ordered by that
    /// node, so the steps a start may take are found by a binary search.
    successors: &'a [Vec<Step>],
    max_depth: usize,
    wanted: WantedRows<'n>,
    search_budget: usize,
    path: Vec<NodeId>,
    on_path: NodeMask,
    way_back: Option<WayBack>,
    edge_path: Vec<EdgeId>,
    shortest: Vec<DependencyCycle>,
    longest_kept: usize,
    total: usize,
    expanded: usize,
    truncated: bool,
}

impl<G: GraphShape> CycleSearch<'_, '_, G> {
    fn expand(&mut self, start: NodeId, current: NodeId) {
        if self.expanded >= self.search_budget {
            self.truncated = true;
            return;
        }
        self.expanded += 1;
        self.path.push(current);
        self.on_path.insert(current);
        let successors = self.successors;
        let steps = successors
            .get(current.index())
            .map_or(&[][..], Vec::as_slice);
        // A step to a node below the start belongs to that node's own search.
        let mut ahead = steps
            .get(steps.partition_point(|(to, _)| *to < start)..)
            .unwrap_or_default();
        if let Some((&(to, closing), rest)) = ahead.split_first()
            && to == start
        {
            self.record(closing);
            ahead = rest;
        }
        if self.path.len() < self.max_depth {
            for &(to, edge_id) in ahead {
                if self.on_path.contains(to) || !self.can_close(to) {
                    continue;
                }
                self.edge_path.push(edge_id);
                self.expand(start, to);
                self.edge_path.pop();
                if self.truncated {
                    break;
                }
            }
        }
        self.on_path.remove(current);
        self.path.pop();
    }

    fn can_close(&self, next: NodeId) -> bool {
        self.way_back
            .as_ref()
            .is_none_or(|way_back| way_back.closes(next, self.path.len(), self.max_depth))
    }

    fn record(&mut self, closing: EdgeId) {
        self.total += 1;
        if self.wanted.limit() == 0
            || self.path.len() > self.longest_kept
            || !self.wanted.is_about_any(&self.path)
        {
            return;
        }
        let mut edges = self.edge_path.clone();
        edges.push(closing);
        self.shortest
            .push(normalized(self.graph, &self.path, &edges));
        if self.shortest.len() == 2 * self.wanted.limit() {
            self.keep_shortest();
        }
    }

    fn keep_shortest(&mut self) {
        self.shortest.sort_by(|left, right| {
            left.nodes
                .len()
                .cmp(&right.nodes.len())
                .then_with(|| compare_text(&left.sort_key, &right.sort_key))
        });
        self.shortest.truncate(self.wanted.limit());
        if self.shortest.len() == self.wanted.limit()
            && let Some(last) = self.shortest.last()
        {
            self.longest_kept = last.nodes.len() - 1;
        }
    }
}

/// A cycle as an answer writes it.
#[derive(Serialize)]
pub struct CycleRow<'a> {
    id: String,
    length: usize,
    nodes: Vec<&'a str>,
    #[serde(rename = "nodeSummaries")]
    node_summaries: Vec<NodeSummary<'a>>,
    edges: Vec<CompiledEdge<'a>>,
}

impl<'a> CycleRow<'a> {
    pub fn of(graph: &'a CompiledGraph, cycle: &DependencyCycle) -> Self {
        Self {
            id: cycle.key.clone(),
            length: cycle.nodes.len() - 1,
            nodes: cycle
                .nodes
                .iter()
                .map(|node| graph.node(*node).slug())
                .collect(),
            node_summaries: summaries(graph, cycle.nodes.iter().copied()),
            edges: cycle
                .edges
                .iter()
                .map(|edge| CompiledEdge::of(graph, *edge))
                .collect(),
        }
    }

    /// The slugs around the cycle, the first again at the end.
    pub fn nodes(&self) -> &[&'a str] {
        &self.nodes
    }
}

#[derive(Serialize)]
struct CycleQuery {
    operation: &'static str,
    #[serde(rename = "maxHops")]
    max_hops: usize,
    limit: usize,
    #[serde(rename = "searchBudget")]
    search_budget: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    types: Option<Vec<&'static str>>,
}

#[derive(Serialize)]
struct CycleEvidence {
    status: &'static str,
    reason: &'static str,
    #[serde(rename = "nextStep")]
    next_step: &'static str,
    recommendation: &'static str,
    #[serde(rename = "saferQuery", skip_serializing_if = "Option::is_none")]
    safer_query: Option<CycleQuery>,
}

#[expect(
    clippy::struct_excessive_bools,
    reason = "each flag is an independent fact the answer reports, not a state of one machine"
)]
#[derive(Serialize)]
pub struct CyclesAnswer<'a> {
    operation: &'static str,
    #[serde(rename = "relationTypes")]
    relation_types: Option<Vec<&'static str>>,
    #[serde(rename = "maxDepth")]
    max_depth: usize,
    #[serde(rename = "searchBudget")]
    search_budget: usize,
    #[serde(rename = "expandedStates")]
    expanded_states: usize,
    exhaustive: bool,
    #[serde(rename = "truncatedByBudget")]
    truncated_by_budget: bool,
    #[serde(rename = "totalCycles")]
    total_cycles: usize,
    #[serde(rename = "totalCyclesExact")]
    total_cycles_exact: bool,
    limited: bool,
    cycles: Vec<CycleRow<'a>>,
    evidence: CycleEvidence,
}

/// What a search for cycles found, before any of it is written.
pub struct CycleFacts {
    /// The shortest cycles, up to the limit, shortest first and equally long ones in the order
    /// of their slugs.
    pub cycles: Vec<DependencyCycle>,
    /// Every cycle found within the bounds, kept or not.
    pub total: usize,
    pub expanded_states: usize,
    /// The search spent its budget, so `total` is a lower bound.
    pub truncated: bool,
}

/// Each node's steps along the edges `types` allows that stay inside its strongly connected
/// component, the first edge to each node only, ordered by the node they lead to. A node on no
/// cycle has none.
fn cyclic_steps(graph: &impl GraphShape, types: Option<&RelationSet>) -> Vec<Vec<Step>> {
    let mut steps: Vec<Vec<Step>> = graph
        .all_nodes()
        .map(|node| {
            let mut node_steps: Vec<Step> = graph
                .leaving(node)
                .iter()
                .filter_map(|&edge_id| {
                    let link = graph.link(edge_id);
                    let to = link.to?;
                    allowed(types, link.via).then_some((to, edge_id))
                })
                .collect();
            // A stable sort keeps the first edge to each node ahead of the rest, which dedup drops.
            node_steps.sort_by_key(|(to, _)| *to);
            node_steps.dedup_by_key(|(to, _)| *to);
            node_steps
        })
        .collect();
    let component = strong_components(&steps, |(to, _)| to.index());
    for (index, node_steps) in steps.iter_mut().enumerate() {
        let own = component.get(index);
        node_steps.retain(|(to, _)| component.get(to.index()) == own);
    }
    steps
}

/// How far a search for cycles goes.
#[derive(Clone, Copy)]
pub(crate) struct CycleBounds<'n> {
    /// The longest cycle looked for, in edges.
    pub max_depth: usize,
    /// Which cycles are kept, the shortest first; all are counted.
    pub wanted: WantedRows<'n>,
    /// How many states the search may expand.
    pub search_budget: usize,
    /// Whether a step that cannot close within `max_depth` is left out before it is expanded. It
    /// finds the same cycles for fewer states, so `cycles`, which reports its states, leaves it off.
    pub only_closing_steps: bool,
}

/// The cycles of the edges `types` allows, within `bounds`, keeping the shortest.
pub(crate) fn find_cycles(
    graph: &impl GraphShape,
    types: Option<&RelationSet>,
    bounds: CycleBounds<'_>,
) -> CycleFacts {
    let CycleBounds {
        max_depth,
        wanted,
        search_budget,
        only_closing_steps,
    } = bounds;
    let successors = cyclic_steps(graph, types);
    let starts: Vec<NodeId> = graph
        .all_nodes()
        .filter(|node| {
            successors
                .get(node.index())
                .is_some_and(|steps| !steps.is_empty())
        })
        .collect();

    let mut search = CycleSearch {
        graph,
        successors: &successors,
        max_depth,
        wanted,
        search_budget,
        path: Vec::new(),
        on_path: NodeMask::empty(graph),
        way_back: (only_closing_steps && !starts.is_empty()).then(|| WayBack::new(&successors)),
        edge_path: Vec::new(),
        shortest: Vec::new(),
        longest_kept: usize::MAX,
        total: 0,
        expanded: 0,
        truncated: false,
    };
    for start in starts {
        if max_depth == 0 || search.truncated {
            break;
        }
        if let Some(way_back) = &mut search.way_back {
            way_back.measure(start, max_depth);
        }
        search.expand(start, start);
    }
    search.keep_shortest();
    CycleFacts {
        cycles: search.shortest,
        total: search.total,
        expanded_states: search.expanded,
        truncated: search.truncated,
    }
}

pub fn cycles<'a>(
    graph: &'a CompiledGraph,
    request: &QueryRequest,
) -> Result<CyclesAnswer<'a>, QueryError> {
    let limit = request.limit.unwrap_or(CYCLES_LIMIT);
    // The search recurses once per step, so the cap is kept here, not only by the tool layer.
    let max_depth = request
        .max_hops
        .or(request.depth)
        .unwrap_or(CYCLES_MAX_HOPS)
        .min(DEPTH_MAX);
    let types = RelationSet::dependencies_unless_named(request.types.as_deref())?;
    let search_budget = request.search_budget(CYCLES_SEARCH_BUDGET);

    let bounds = CycleBounds {
        max_depth,
        wanted: WantedRows::first(limit),
        search_budget,
        only_closing_steps: false,
    };
    let search = find_cycles(graph, types.as_ref(), bounds);

    let complete = !search.truncated && search.total <= limit;
    let relation_types = types.as_ref().map(RelationSet::sorted_names);
    let rows: Vec<CycleRow<'a>> = search
        .cycles
        .iter()
        .map(|cycle| CycleRow::of(graph, cycle))
        .collect();
    Ok(CyclesAnswer {
        operation: "cycles",
        relation_types: relation_types.clone(),
        max_depth,
        search_budget,
        expanded_states: search.expanded_states,
        exhaustive: !search.truncated,
        truncated_by_budget: search.truncated,
        total_cycles: search.total,
        total_cycles_exact: !search.truncated,
        limited: search.total > rows.len() || search.truncated,
        cycles: rows,
        evidence: CycleEvidence {
            status: if complete { "complete" } else { "partial" },
            reason: if search.truncated {
                "search_budget"
            } else if search.total > limit {
                "limit"
            } else {
                "complete"
            },
            next_step: if complete { "use" } else { "narrow" },
            recommendation: if complete {
                "Safe to treat totalCycles as complete for the requested bounds: zero means acyclic within maxDepth."
            } else if search.truncated {
                "Search budget hit before the graph was exhausted, so totalCycles is a lower bound and zero does NOT mean acyclic. Reduce maxHops, narrow types, or raise searchBudget."
            } else {
                "totalCycles is exact, but the list holds only the shortest cycles up to limit; raise limit to see the rest."
            },
            safer_query: (!complete).then(|| CycleQuery {
                operation: "cycles",
                max_hops: if max_depth > 2 {
                    max_depth - 2
                } else {
                    max_depth
                },
                limit: limit.min(10),
                search_budget: search_budget.min(1000),
                types: relation_types,
            }),
        },
    })
}
