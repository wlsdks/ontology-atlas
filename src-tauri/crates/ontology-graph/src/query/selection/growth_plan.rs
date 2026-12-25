//! `growth_plan`: what the vault should add, repair or read next, grouped so an agent works
//! through one kind of gap at a time. It only lists candidates; each write waits for a person.

use serde::Serialize;

use super::growth_candidates::{
    DanglingReferenceRow, ExternalElements, NodeCandidate, dangling_references, empty_domains,
    external_elements, unassigned_nodes,
};
use super::relation_recommendations::{RecommendRelationsAnswer, recommend};
use super::selection_request::UncertaintyRead;
use crate::compiled_graph::CompiledGraph;
use crate::query::operation_defaults::GROWTH_PLAN_LIMIT;
use crate::query::query_error::QueryError;
use crate::query::request::QueryRequest;
use crate::query::walks::row_page::RowPage;
use crate::query::wanted_rows::WantedRows;

/// The reads the vault's own uncertainty sections ask for. `no_bodies` says no body was looked at
/// (the vault holds no node, or the answer is a brief that never reads bodies), so an empty list is
/// never taken for "nothing to read". The reads themselves come from
/// outside the graph (`OutsideFacts::next_reads`): finding them means reading the prose of each
/// uncertainty section, which belongs to the meaning slice, and ordering them means looking at the
/// source files, which belongs to the source scan.
struct NextReads {
    total: usize,
    rows: Vec<UncertaintyRead>,
    reason: Option<&'static str>,
}

impl NextReads {
    fn of(bodies_looked_at: bool, reads: Option<&[UncertaintyRead]>, limit: usize) -> Self {
        if !bodies_looked_at {
            return Self {
                total: 0,
                rows: Vec::new(),
                reason: Some("no_bodies"),
            };
        }
        let all = reads.unwrap_or_default();
        Self {
            total: all.len(),
            rows: all.iter().take(limit).cloned().collect(),
            reason: None,
        }
    }
}

#[derive(Serialize, Clone)]
pub struct GrowthSummary {
    #[serde(rename = "relationRecommendations")]
    relation_recommendations: usize,
    #[serde(rename = "externalElementRefs")]
    external_element_refs: usize,
    #[serde(rename = "externalElementRefsIgnored")]
    external_element_refs_ignored: usize,
    #[serde(rename = "danglingReferences")]
    dangling_references: usize,
    #[serde(rename = "unassignedNodes")]
    unassigned_nodes: usize,
    #[serde(rename = "emptyDomains")]
    empty_domains: usize,
    #[serde(rename = "nextReads")]
    next_reads: usize,
    #[serde(rename = "nextReadsReason", skip_serializing_if = "Option::is_none")]
    next_reads_reason: Option<&'static str>,
    /// The writes waiting. A next read is not a write, so it is not counted here.
    #[serde(rename = "totalActions")]
    total_actions: usize,
}

impl GrowthSummary {
    pub fn recommendations(&self) -> usize {
        self.relation_recommendations
    }

    pub fn dangling(&self) -> usize {
        self.dangling_references
    }

    pub fn external(&self) -> usize {
        self.external_element_refs
    }

    pub fn total_actions(&self) -> usize {
        self.total_actions
    }
}

#[derive(Serialize)]
pub struct GrowthPlanAnswer<'a> {
    operation: &'static str,
    pub(super) summary: GrowthSummary,
    #[serde(rename = "relationRecommendations")]
    pub(super) relation_recommendations: RecommendRelationsAnswer<'a>,
    #[serde(rename = "externalElementRefs")]
    pub(super) external_element_refs: ExternalElements<'a>,
    #[serde(rename = "danglingReferences")]
    pub(super) dangling_references: RowPage<DanglingReferenceRow<'a>>,
    #[serde(rename = "unassignedNodes")]
    unassigned_nodes: RowPage<NodeCandidate<'a>>,
    #[serde(rename = "emptyDomains")]
    empty_domains: RowPage<NodeCandidate<'a>>,
    #[serde(rename = "nextReads")]
    next_reads: Vec<UncertaintyRead>,
}

pub fn growth_plan<'a>(
    graph: &'a CompiledGraph,
    request: &QueryRequest,
) -> Result<GrowthPlanAnswer<'a>, QueryError> {
    let limit = request.limit.unwrap_or(GROWTH_PLAN_LIMIT);
    growth_plan_with_limit(graph, request, limit, BodiesLookedAt::Yes)
}

/// Whether the answer is one that reads the bodies of the nodes for their next reads.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum BodiesLookedAt {
    Yes,
    No,
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "its signature matches the functions it stands beside, which can fail"
)]
/// The plan with `limit` rows per group, which `workspace_brief` asks for with its own limit.
pub fn growth_plan_with_limit<'a>(
    graph: &'a CompiledGraph,
    request: &QueryRequest,
    limit: usize,
    bodies: BodiesLookedAt,
) -> Result<GrowthPlanAnswer<'a>, QueryError> {
    let outside = &request.selection.outside;
    let wanted = WantedRows::first(limit);
    let recommendations = RecommendRelationsAnswer::of(recommend(graph, None, wanted), limit);
    let external = external_elements(graph, &outside.ignore_patterns, wanted);
    let dangling = dangling_references(graph, wanted);
    let unassigned = unassigned_nodes(graph, wanted);
    let empty = empty_domains(graph, wanted);
    let next_reads = NextReads::of(
        bodies == BodiesLookedAt::Yes && !graph.nodes().is_empty(),
        outside.next_reads.as_deref(),
        limit,
    );
    let summary = GrowthSummary {
        relation_recommendations: recommendations.total(),
        external_element_refs: external.total(),
        external_element_refs_ignored: external.ignored(),
        dangling_references: dangling.total(),
        unassigned_nodes: unassigned.total(),
        empty_domains: empty.total(),
        next_reads: next_reads.total,
        next_reads_reason: next_reads.reason,
        total_actions: recommendations.total() + external.total() + dangling.total(),
    };
    Ok(GrowthPlanAnswer {
        operation: "growth_plan",
        summary,
        relation_recommendations: recommendations,
        external_element_refs: external,
        dangling_references: dangling,
        unassigned_nodes: unassigned,
        empty_domains: empty,
        next_reads: next_reads.rows,
    })
}
