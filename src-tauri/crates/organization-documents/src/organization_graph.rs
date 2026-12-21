//! The organization map's graph (`docs/specs/2026-12-04-organization-map.md`, "What is drawn"): a
//! node per organization document and a link per standing answer that names another document.
//! Every standing answer, disagreement, missing answer and late promise is the overview's own;
//! this only reads them as nodes and links.

use std::collections::{BTreeSet, HashMap, HashSet};

use serde::Serialize;

use crate::folder_read::FolderRead;
use crate::folder_reading::PROMISED_BY;
use crate::overview::{Overview, OverviewAnswer, overview};
use crate::shape::{Basis, Day, DocumentType, IN};

/// The relations whose first standing link gives a document other than a unit or a role its home.
/// Each type answers at most one of them.
pub const HOME_RELATIONS: [&str; 5] = [
    "owned_by",
    "done_by",
    "decided_by",
    PROMISED_BY,
    "wanted_by",
];

/// The order a link lists its bases in, which is the order the map's line style picks from.
const BASIS_ORDER: [Basis; 3] = [Basis::Seen, Basis::Written, Basis::Said];

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizationGraph {
    /// Every organization document, in the folder's order.
    pub nodes: Vec<OrganizationNode>,
    /// In the folder's order of `from`, then the shape's order of relations, then the overview's
    /// order of answers.
    pub links: Vec<OrganizationLink>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizationNode {
    pub slug: String,
    #[serde(rename = "type")]
    pub kind: DocumentType,
    pub title: String,
    /// The unit the document gathers around: a unit is its own; a role's is its standing `in`;
    /// any other document's is the unit its first standing owner, doer, decider, promiser or
    /// wanter names, or that role's unit.
    pub home: Option<String>,
    /// The relations the folder expects of the document with no standing answer.
    pub not_known: Vec<String>,
    /// A commitment whose latest standing due date has passed and that is not closed.
    pub past_due: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizationLink {
    pub from: String,
    pub says: String,
    pub to: String,
    /// The distinct bases of the answer's claims that are not ruled out, seen, written, said.
    pub bases: Vec<Basis>,
    /// The overview lists `from` and `says` as a place where accounts differ.
    pub differs: bool,
}

/// The graph of the folder on `today` (`YYYY-MM-DD`). Linear in the folder's claims.
pub fn organization_graph(folder: &FolderRead, today: &Day) -> OrganizationGraph {
    graph_of(&overview(folder, today))
}

fn bases(answer: &OverviewAnswer) -> Vec<Basis> {
    let present: BTreeSet<Basis> = answer
        .claims
        .iter()
        .filter(|claim| claim.ruled_out.is_none())
        .map(|claim| claim.basis)
        .collect();
    BASIS_ORDER
        .into_iter()
        .filter(|basis| present.contains(basis))
        .collect()
}

fn graph_of(overview: &Overview) -> OrganizationGraph {
    let kinds: HashMap<&str, DocumentType> = overview
        .documents
        .iter()
        .map(|document| (document.slug.as_str(), document.kind))
        .collect();
    let differs: HashSet<(&str, &str)> = overview
        .accounts_differ
        .iter()
        .map(|row| (row.slug.as_str(), row.says.as_str()))
        .collect();
    let mut links: Vec<OrganizationLink> = Vec::new();
    for document in &overview.documents {
        for relation in &document.relations {
            for answer in relation.answers.iter().filter(|answer| answer.standing) {
                let Some(to) = answer.to.as_deref() else {
                    continue;
                };
                if to == document.slug || !kinds.contains_key(to) {
                    continue;
                }
                links.push(OrganizationLink {
                    from: document.slug.clone(),
                    says: relation.says.clone(),
                    to: to.to_string(),
                    bases: bases(answer),
                    differs: differs.contains(&(document.slug.as_str(), relation.says.as_str())),
                });
            }
        }
    }
    // Each document's links in the order they were made, so a first link is found among its own.
    let mut links_from: HashMap<&str, Vec<&OrganizationLink>> = HashMap::new();
    for link in &links {
        links_from.entry(link.from.as_str()).or_default().push(link);
    }
    let first_link = |from: &str, says: &[&str]| -> Option<&str> {
        links_from
            .get(from)?
            .iter()
            .find(|link| says.contains(&link.says.as_str()))
            .map(|link| link.to.as_str())
    };
    let unit_of_role: HashMap<&str, &str> = overview
        .documents
        .iter()
        .filter(|document| document.kind == DocumentType::Role)
        .filter_map(|document| Some((document.slug.as_str(), first_link(&document.slug, &[IN])?)))
        .collect();
    let home = |slug: &str, kind: DocumentType| -> Option<String> {
        let unit = match kind {
            DocumentType::Unit => Some(slug),
            DocumentType::Role => unit_of_role.get(slug).copied(),
            _ => first_link(slug, &HOME_RELATIONS).and_then(|holder| match kinds.get(holder) {
                Some(DocumentType::Role) => unit_of_role.get(holder).copied(),
                _ => Some(holder),
            }),
        };
        unit.map(str::to_string)
    };
    let mut not_known: HashMap<&str, Vec<String>> = HashMap::new();
    for row in &overview.not_known {
        not_known
            .entry(row.slug.as_str())
            .or_default()
            .push(row.missing.clone());
    }
    let past_due: HashSet<&str> = overview
        .past_due
        .iter()
        .map(|row| row.slug.as_str())
        .collect();
    let nodes = overview
        .documents
        .iter()
        .map(|document| OrganizationNode {
            slug: document.slug.clone(),
            kind: document.kind,
            title: document.title.clone(),
            home: home(&document.slug, document.kind),
            not_known: not_known
                .get(document.slug.as_str())
                .cloned()
                .unwrap_or_default(),
            past_due: past_due.contains(document.slug.as_str()),
        })
        .collect();
    OrganizationGraph { nodes, links }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::*;
    use crate::folder_read::judge_folder;
    use crate::organization_document::OrganizationDocument;
    use crate::shape::day;
    use crate::source_text::SourceText;

    const TODAY: &str = "2026-11-25";
    const TEAM: &str = "organization/units/claims-team";
    const LEAD: &str = "organization/roles/lead";
    const FINANCE: &str = "organization/roles/finance";
    const WORK: &str = "organization/work/claims";
    const DECISION: &str = "organization/decisions/refunds";
    const SYSTEM: &str = "organization/systems/ledger";

    /// One claim's lines; `more` holds extra keys, each `key: value`.
    fn claim(says: &str, answer: &str, basis: &str, more: &[&str]) -> String {
        let answer_key = if answer.starts_with("organization/") {
            "to"
        } else {
            "value"
        };
        let by = if basis == "said" {
            format!("    by: {LEAD}\n")
        } else {
            String::new()
        };
        let more: String = more.iter().map(|line| format!("    {line}\n")).collect();
        format!(
            "  - says: {says}\n    {answer_key}: \"{answer}\"\n    basis: {basis}\n{by}    when: 2026-11-01\n{more}    source: sources/notes.md\n    quote: \"{says} {answer}\"\n"
        )
    }

    fn document(kind: &str, claims: &[String]) -> String {
        let claims = if claims.is_empty() {
            " []\n".to_string()
        } else {
            format!("\n{}", claims.concat())
        };
        format!(
            "---\ntype: {kind}\ntitle: T {kind}\nsummary: S.\nclaims:{claims}---\n\n## Summary\n\n## Open questions\n\n## My reading\n"
        )
    }

    /// The graph of the claims team, its lead's seat in it, the finance seat in no unit, and
    /// `more` documents, which the judge finds nothing wrong in.
    fn graph_with(more: Vec<(&str, String)>) -> OrganizationGraph {
        graph_judged(more, &[])
    }

    /// [`graph_with`] where the judge finds exactly the problems coded `expected`.
    fn graph_judged(more: Vec<(&str, String)>, expected: &[&str]) -> OrganizationGraph {
        let mut documents = vec![
            (TEAM, document("unit", &[])),
            (LEAD, document("role", &[claim("in", TEAM, "written", &[])])),
            (FINANCE, document("role", &[])),
        ];
        documents.extend(more);
        let read = documents
            .into_iter()
            .map(|(slug, text)| {
                (
                    slug.to_string(),
                    OrganizationDocument::read(text).map_err(|reason| reason.to_string()),
                )
            })
            .collect();
        let folder = judge_folder(
            read,
            |cited| {
                cited
                    .into_iter()
                    .map(|path| (path, SourceText::NotReadableHere))
                    .collect()
            },
            Vec::new(),
            BTreeSet::new(),
        );
        let problems: Vec<&str> = folder
            .documents
            .iter()
            .flat_map(|read| &read.judgement.problems)
            .map(|problem| problem.code.as_str())
            .collect();
        assert_eq!(problems, expected);
        organization_graph(&folder, &day(TODAY))
    }

    fn links_from<'a>(graph: &'a OrganizationGraph, slug: &str) -> Vec<(&'a str, &'a str)> {
        graph
            .links
            .iter()
            .filter(|link| link.from == slug)
            .map(|link| (link.says.as_str(), link.to.as_str()))
            .collect()
    }

    /// The one line leaving `from`.
    fn only_link<'a>(graph: &'a OrganizationGraph, from: &str) -> &'a OrganizationLink {
        let leaving: Vec<&OrganizationLink> = graph
            .links
            .iter()
            .filter(|link| link.from == from)
            .collect();
        assert_eq!(leaving.len(), 1, "{leaving:?}");
        leaving[0]
    }

    fn node<'a>(graph: &'a OrganizationGraph, slug: &str) -> &'a OrganizationNode {
        graph.nodes.iter().find(|node| node.slug == slug).unwrap()
    }

    #[test]
    fn a_standing_answer_draws_a_line_and_a_ruled_out_or_retired_one_draws_none() {
        let standing = graph_with(vec![(
            DECISION,
            document("decision", &[claim("decided_by", LEAD, "written", &[])]),
        )]);
        assert_eq!(links_from(&standing, DECISION), [("decided_by", LEAD)]);
        let ruled_out = graph_with(vec![(
            DECISION,
            document(
                "decision",
                &[claim(
                    "decided_by",
                    LEAD,
                    "written",
                    &["ruled_out: 2026-11-20"],
                )],
            ),
        )]);
        assert_eq!(links_from(&ruled_out, DECISION), []);
        let history = graph_with(vec![(
            DECISION,
            document(
                "decision",
                &[claim("decided_by", LEAD, "written", &["until: 2026-11-10"])],
            ),
        )]);
        assert_eq!(links_from(&history, DECISION), []);
    }

    #[test]
    fn a_plain_text_answer_or_one_naming_no_document_draws_no_line() {
        let graph = graph_judged(
            vec![
                (
                    WORK,
                    document(
                        "work",
                        &[
                            claim("done_by", LEAD, "written", &[]),
                            claim("uses", SYSTEM, "written", &[]),
                            claim("steps", "intake, review", "written", &[]),
                        ],
                    ),
                ),
                (
                    DECISION,
                    document("decision", &[claim("threshold", "500", "written", &[])]),
                ),
                (
                    "organization/roles/head",
                    document(
                        "role",
                        &[claim(
                            "reports_to",
                            "organization/roles/head",
                            "written",
                            &[],
                        )],
                    ),
                ),
            ],
            &["target-missing"],
        );
        assert_eq!(links_from(&graph, WORK), [("done_by", LEAD)]);
        assert_eq!(links_from(&graph, DECISION), []);
        assert_eq!(links_from(&graph, "organization/roles/head"), []);
        assert!(graph.nodes.iter().all(|node| node.slug != SYSTEM));
    }

    #[test]
    fn a_line_lists_the_bases_of_its_claims_not_ruled_out_seen_then_written_then_said() {
        let graph = graph_with(vec![(
            WORK,
            document(
                "work",
                &[
                    claim("done_by", LEAD, "said", &[]),
                    claim("done_by", LEAD, "written", &[]),
                    claim("done_by", LEAD, "seen", &["ruled_out: 2026-11-20"]),
                    claim("done_by", LEAD, "said", &[]),
                ],
            ),
        )]);
        assert_eq!(only_link(&graph, WORK).bases, [Basis::Written, Basis::Said]);
        let seen = graph_with(vec![(
            WORK,
            document(
                "work",
                &[
                    claim("done_by", LEAD, "said", &[]),
                    claim("done_by", LEAD, "seen", &[]),
                ],
            ),
        )]);
        assert_eq!(only_link(&seen, WORK).bases, [Basis::Seen, Basis::Said]);
    }

    #[test]
    fn lines_of_a_relation_whose_accounts_differ_carry_the_mark_and_a_single_answer_does_not() {
        let differ = graph_with(vec![(
            DECISION,
            document(
                "decision",
                &[
                    claim("decided_by", LEAD, "written", &[]),
                    claim("decided_by", FINANCE, "said", &[]),
                ],
            ),
        )]);
        let marks: Vec<(&str, bool)> = differ
            .links
            .iter()
            .filter(|link| link.from == DECISION)
            .map(|link| (link.to.as_str(), link.differs))
            .collect();
        assert_eq!(marks, [(LEAD, true), (FINANCE, true)]);
        let agree = graph_with(vec![(
            DECISION,
            document(
                "decision",
                &[
                    claim("decided_by", LEAD, "written", &[]),
                    claim("decided_by", LEAD, "said", &[]),
                ],
            ),
        )]);
        assert!(!only_link(&agree, DECISION).differs);
    }

    #[test]
    fn an_expected_relation_with_no_standing_answer_is_not_known_and_one_with_an_answer_is() {
        let graph = graph_with(vec![
            (DECISION, document("decision", &[])),
            (
                "organization/decisions/vendor",
                document("decision", &[claim("decided_by", LEAD, "written", &[])]),
            ),
        ]);
        assert_eq!(node(&graph, DECISION).not_known, ["decided_by"]);
        assert!(
            node(&graph, "organization/decisions/vendor")
                .not_known
                .is_empty()
        );
        assert_eq!(node(&graph, FINANCE).not_known, ["in"]);
    }

    #[test]
    fn a_commitment_is_past_due_by_the_overviews_rule() {
        let commitment = |due: &str| {
            document(
                "commitment",
                &[
                    claim("promised_by", LEAD, "written", &[]),
                    claim("promised_to", FINANCE, "written", &[]),
                    claim("due", due, "written", &[]),
                    claim("state", "promised", "written", &[]),
                ],
            )
        };
        let late = "organization/commitments/late";
        let early = "organization/commitments/early";
        let graph = graph_with(vec![
            (late, commitment("2026-11-20")),
            (early, commitment("2026-12-20")),
        ]);
        assert!(node(&graph, late).past_due);
        assert!(!node(&graph, early).past_due);
    }

    #[test]
    fn a_document_gathers_around_its_unit_through_its_holder_and_has_none_without_one() {
        let graph = graph_with(vec![
            (
                WORK,
                document("work", &[claim("done_by", LEAD, "written", &[])]),
            ),
            (
                SYSTEM,
                document("system", &[claim("owned_by", TEAM, "written", &[])]),
            ),
            (
                DECISION,
                document("decision", &[claim("decided_by", FINANCE, "written", &[])]),
            ),
            (
                "organization/work/unheld",
                document("work", &[claim("uses", SYSTEM, "written", &[])]),
            ),
        ]);
        let homes: Vec<(&str, Option<&str>)> = graph
            .nodes
            .iter()
            .map(|node| (node.slug.as_str(), node.home.as_deref()))
            .collect();
        assert_eq!(
            homes,
            [
                (DECISION, None),
                (FINANCE, None),
                (LEAD, Some(TEAM)),
                (SYSTEM, Some(TEAM)),
                (TEAM, Some(TEAM)),
                (WORK, Some(TEAM)),
                ("organization/work/unheld", None),
            ]
        );
    }
}
