//! The health of the folder a window holds: the six checks `health` runs, over the graph of its
//! notes, with nothing refused. `health` and this read the same searches and the same verdicts;
//! they differ only in how a name is resolved ([`NoteGraph`]) and in the bounds below.

use super::clusters::connected_components;
use super::health_verdicts::{HealthCounts, HealthVerdict, is_actionable, overall_status};
use super::missing_domain_links::{HeldElements, missing_domain_links};
use crate::note_graph::NoteGraph;
use crate::query::operation_defaults::CYCLES_MAX_HOPS;
use crate::query::relation_set::RelationSet;
use crate::query::walks::dependency_cycles::{CycleBounds, find_cycles};
use crate::query::wanted_rows::WantedRows;
use vault_document::VaultNote;

/// States the cycle count may expand; past it the count is a floor.
const CYCLE_SEARCH_BUDGET: usize = 500_000;

/// A capability or element its domain does not list.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MissingDomainLink<'a> {
    pub slug: &'a str,
    pub domain: &'a str,
}

#[derive(Debug)]
pub struct FolderHealth<'a> {
    pub status: &'static str,
    /// `vault_present`, `compile_issues`, `unresolved_edges`, `dependency_cycles`,
    /// `relation_recommendations` and `components`, in that order.
    pub checks: [HealthVerdict; 6],
    /// The cycle search spent its budget, so its count is a floor.
    pub dependency_cycles_partial: bool,
    pub missing_domain_links: Vec<MissingDomainLink<'a>>,
    /// The groups of nodes no edge joins to the largest one, the largest first, each in slug order.
    pub islands: Vec<Vec<&'a str>>,
}

/// O(nodes and edges) beside the cycle search, which its budget bounds.
pub fn folder_health<N: VaultNote>(notes: &[N]) -> FolderHealth<'_> {
    let graph = NoteGraph::of(notes);
    let groups: Vec<_> = connected_components(&graph, None)
        .into_iter()
        .filter(|group| is_actionable(&graph, group))
        .collect();
    let cycles = find_cycles(
        &graph,
        Some(&RelationSet::dependencies()),
        CycleBounds {
            max_depth: CYCLES_MAX_HOPS,
            wanted: WantedRows::first(0),
            search_budget: CYCLE_SEARCH_BUDGET,
            only_closing_steps: true,
        },
    );
    let missing = missing_domain_links(&graph, None, HeldElements::Counted);
    let checks = HealthCounts {
        nodes: graph.len(),
        issues: graph.issues,
        unresolved_edges: graph.unresolved,
        dependency_cycles: cycles.total,
        dependencies_in_order: true,
        missing_domain_links: missing.len(),
        actionable_components: groups.len(),
    }
    .verdicts();
    FolderHealth {
        status: overall_status(checks.iter().map(|check| check.status)),
        checks,
        dependency_cycles_partial: cycles.truncated,
        missing_domain_links: missing
            .iter()
            .map(|link| MissingDomainLink {
                slug: graph.slug(link.member),
                domain: graph.slug(link.domain),
            })
            .collect(),
        islands: groups
            .iter()
            .skip(1)
            .map(|group| group.iter().map(|node| graph.slug(*node)).collect())
            .collect(),
    }
}
