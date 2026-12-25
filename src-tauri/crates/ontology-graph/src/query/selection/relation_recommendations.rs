//! `recommend_relations`: the domain links the vault's own `domain:` fields imply and the domain
//! does not state back. A capability or element names its domain; the domain should list it, and
//! the one thing every such row proposes is that single `add_relations` call.

use serde::Serialize;

use super::missing_domain_links::{HeldElements, missing_domain_links};
use super::proposed_action::ProposedAction;
use crate::compiled_graph::CompiledGraph;
use crate::query::node_summary::NodeSummary;
use crate::query::operation_defaults::RECOMMEND_RELATIONS_LIMIT;
use crate::query::query_error::QueryError;
use crate::query::request::QueryRequest;
use crate::query::wanted_rows::WantedRows;
use vault_document::frontmatter::Value;

#[derive(Serialize)]
pub struct RecommendationNodes<'a> {
    from: NodeSummary<'a>,
    to: NodeSummary<'a>,
}

impl RecommendationNodes<'_> {
    pub fn source_slug(&self) -> &str {
        self.from.slug()
    }

    pub fn target_slug(&self) -> &str {
        self.to.slug()
    }
}

#[derive(Serialize)]
pub struct Recommendation<'a> {
    kind: &'static str,
    pub(crate) score: f64,
    pub(crate) from: &'a str,
    pub(crate) to: &'a str,
    relation: &'static str,
    pub(crate) reason: String,
    #[serde(rename = "proposedAction")]
    pub(crate) proposed_action: ProposedAction,
    pub(crate) nodes: RecommendationNodes<'a>,
}

/// Every missing link, counted; only the first `limit` are written out.
pub struct Recommendations<'a> {
    pub total: usize,
    pub rows: Vec<Recommendation<'a>>,
}

/// The links missing for capabilities and elements, of `kind` only when one is asked for.
pub fn recommend<'a>(
    graph: &'a CompiledGraph,
    kind: Option<&str>,
    wanted: WantedRows<'_>,
) -> Recommendations<'a> {
    let missing = missing_domain_links(graph, kind, HeldElements::Skipped);
    let rows = missing
        .iter()
        .filter(|link| wanted.is_about_any(&[link.domain, link.member]))
        .take(wanted.limit())
        .map(|link| {
            let member = graph.node(link.member);
            let domain_name = match member.domain() {
                Some(Value::Text(text)) => text.as_str(),
                _ => "",
            };
            let (domain_slug, relation) = (graph.node(link.domain).slug(), link.relation);
            Recommendation {
                kind: "missing_domain_containment",
                score: 1.0,
                from: domain_slug,
                to: member.slug(),
                relation,
                reason: format!(
                    "{} has domain \"{domain_name}\", but {domain_slug} does not link back via {relation}.",
                    member.slug()
                ),
                proposed_action: ProposedAction::add_relation(domain_slug, member.slug(), relation),
                nodes: RecommendationNodes {
                    from: NodeSummary::of(graph, link.domain),
                    to: NodeSummary::of(graph, link.member),
                },
            }
        })
        .collect();
    Recommendations {
        total: missing.len(),
        rows,
    }
}

#[derive(Serialize)]
pub struct RecommendRelationsAnswer<'a> {
    operation: &'static str,
    mode: &'static str,
    #[serde(rename = "totalRecommendations")]
    total_recommendations: usize,
    limited: bool,
    recommendations: Vec<Recommendation<'a>>,
}

impl<'a> RecommendRelationsAnswer<'a> {
    pub fn of(found: Recommendations<'a>, limit: usize) -> Self {
        Self {
            operation: "recommend_relations",
            mode: "domain_containment",
            total_recommendations: found.total,
            limited: found.total > limit,
            recommendations: found.rows,
        }
    }

    pub fn total(&self) -> usize {
        self.total_recommendations
    }

    pub fn rows(&self) -> &[Recommendation<'a>] {
        &self.recommendations
    }
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "its signature matches the functions it stands beside, which can fail"
)]
pub fn recommend_relations<'a>(
    graph: &'a CompiledGraph,
    request: &QueryRequest,
) -> Result<RecommendRelationsAnswer<'a>, QueryError> {
    let limit = request.limit.unwrap_or(RECOMMEND_RELATIONS_LIMIT);
    let found = recommend(
        graph,
        request.selection.arguments.kind.as_deref(),
        WantedRows::first(limit),
    );
    Ok(RecommendRelationsAnswer::of(found, limit))
}
