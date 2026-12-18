//! The verdict of each check of a graph's health, from what was counted: the one place that says
//! which count passes, warns, fails or only informs. `health` words them for an agent; the app
//! draws them.

use crate::compiled_graph::NodeId;
use crate::query::graph_shape::GraphShape;

/// Kinds that hold the graph together without being part of what it describes; a group made only
/// of them is not an island worth reporting.
const IGNORED_COMPONENT_KINDS: [&str; 1] = ["vault-readme"];

pub(crate) const PASS: &str = "pass";
pub(crate) const WARN: &str = "warn";
pub(crate) const FAIL: &str = "fail";
const INFO: &str = "info";

/// What the six checks judge.
#[derive(Debug, Clone, Copy)]
pub(crate) struct HealthCounts {
    pub nodes: usize,
    pub issues: usize,
    pub unresolved_edges: usize,
    pub dependency_cycles: usize,
    /// Whether the dependencies can be put in order, when the caller asked; a search that counted
    /// no cycle has not shown it.
    pub dependencies_in_order: bool,
    pub missing_domain_links: usize,
    pub actionable_components: usize,
}

/// One check's verdict and the count it was judged on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HealthVerdict {
    pub id: &'static str,
    pub status: &'static str,
    pub count: usize,
}

const fn pass_at_none(count: usize, otherwise: &'static str) -> &'static str {
    if count == 0 { PASS } else { otherwise }
}

impl HealthCounts {
    /// The six checks in the order every answer lists them.
    pub(crate) fn verdicts(self) -> [HealthVerdict; 6] {
        let verdict = |id, status, count| HealthVerdict { id, status, count };
        [
            // An empty folder fails, or a wrong folder reads as healthy.
            verdict(
                "vault_present",
                if self.nodes == 0 { FAIL } else { PASS },
                self.nodes,
            ),
            verdict(
                "compile_issues",
                pass_at_none(self.issues, WARN),
                self.issues,
            ),
            verdict(
                "unresolved_edges",
                pass_at_none(self.unresolved_edges, WARN),
                self.unresolved_edges,
            ),
            verdict(
                "dependency_cycles",
                match (self.dependency_cycles, self.dependencies_in_order) {
                    (0, true) => PASS,
                    (0, false) => WARN,
                    _ => FAIL,
                },
                self.dependency_cycles,
            ),
            verdict(
                "relation_recommendations",
                pass_at_none(self.missing_domain_links, WARN),
                self.missing_domain_links,
            ),
            verdict(
                "components",
                if self.actionable_components <= 1 {
                    PASS
                } else {
                    INFO
                },
                self.actionable_components,
            ),
        ]
    }
}

/// The word for the whole: one check that fails or warns asks for attention.
pub(crate) fn overall_status(statuses: impl IntoIterator<Item = &'static str>) -> &'static str {
    if statuses
        .into_iter()
        .any(|status| status == FAIL || status == WARN)
    {
        "needs_attention"
    } else {
        "healthy"
    }
}

/// Whether a group holds anything the health check counts.
pub(crate) fn is_actionable(graph: &impl GraphShape, group: &[NodeId]) -> bool {
    !group
        .iter()
        .all(|id| IGNORED_COMPONENT_KINDS.contains(&graph.kind_of(*id)))
}
