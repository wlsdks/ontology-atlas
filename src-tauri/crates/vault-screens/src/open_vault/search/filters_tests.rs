//! The map palette's filters over the two real folders the specification counts: the sample
//! Storefront (`samples/storefront`) and this repository's own map (`docs/ontology`), opened as the
//! app opens them, so every fact comes from the held folder.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use map_model::{MapGraph, MapRows, StatedKind};
use name_match::narrowing::{GitMarks, GitUnknown};
use name_match::wire::PreparedSnapshot;
use open_folder::{Cancellation, FolderMessage, OpenFolder, Receiver};

use super::*;
use crate::open_vault::OpenVaults;
use crate::open_vault::protocol::{OpenVaultIdentity, RequestKind, RequestStamp};
use crate::open_vault::search::{SearchReply, SearchRequest, filtered_search};

/// Keeps the names the held folder prepares for its searches.
#[derive(Default)]
struct Names(Option<Arc<PreparedSnapshot>>);

impl Receiver for Names {
    fn message(&mut self, _message: FolderMessage) {}

    fn names(&mut self, _revision: u32, names: &Arc<PreparedSnapshot>) {
        self.0 = Some(Arc::clone(names));
    }
}

fn repository(path: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../..")
        .join(path)
}

/// The folder at `path` held as the app holds it, and its prepared names.
fn held(path: &str) -> (OpenFolder, Arc<PreparedSnapshot>) {
    let mut folder = OpenFolder::new(
        granted_vault::GrantedVault::at(&repository(path))
            .open()
            .unwrap(),
        1,
    );
    let mut names = Names::default();
    folder.open(&Cancellation::default(), &mut names);
    (folder, names.0.expect("an open prepares names"))
}

fn ask(query: &str) -> FilteredSearchRequest {
    FilteredSearchRequest {
        search: SearchRequest {
            stamp: RequestStamp {
                open_id: 1,
                revision: 1,
                request: 1,
            },
            query: query.into(),
            kinds: Vec::new(),
            project_ids: Vec::new(),
            limit: 200,
        },
        filters: None,
        count: None,
        offer: None,
        git: None,
    }
}

fn searched(
    names: &Arc<PreparedSnapshot>,
    request: &FilteredSearchRequest,
    git: GitMarks,
) -> SearchReply {
    let vaults = OpenVaults::default();
    let identity = OpenVaultIdentity {
        open_id: 1,
        revision: 1,
    };
    vaults.accept_held("main", identity, Arc::clone(names));
    let (names, cancellation) = vaults
        .begin_request("main", request.search.stamp, RequestKind::Search)
        .unwrap();
    filtered_search(&names, request, git, &cancellation).unwrap()
}

fn counted(reply: &SearchReply) -> Vec<(FilterChoice, Option<u32>, Option<GitUnknownName>)> {
    reply
        .counts
        .as_ref()
        .unwrap()
        .iter()
        .map(|row| (row.value.clone(), row.count, row.unknown))
        .collect()
}

fn titles(names: &PreparedSnapshot, reply: &SearchReply) -> Vec<String> {
    reply
        .rows
        .iter()
        .map(|row| names.concept_id(row.node as usize).unwrap().to_string())
        .collect()
}

fn review(value: ReviewName) -> FilterChoice {
    FilterChoice::Review(value)
}

/// The specification's counts (D3, acceptance 4): 122 not checked yet, Shopping Cart checked,
/// Refund Processing changed after review, Account Closure waiting for a decision; Code changed
/// unknown, never 0.
#[test]
fn storefront_counts_its_review_marks_as_the_specification_does() {
    let (_, names) = held("samples/storefront");
    let mut request = ask("");
    request.count = Some(FilterKeyName::Review);
    let reply = searched(&names, &request, GitMarks::reading());
    assert_eq!(reply.concept_count, 125);
    assert_eq!(
        counted(&reply),
        [
            (review(ReviewName::NeedsDecision), Some(1), None),
            (review(ReviewName::ChangedAfter), Some(1), None),
            (review(ReviewName::Checked), Some(1), None),
            (review(ReviewName::NotChecked), Some(122), None),
            (
                review(ReviewName::CodeChanged),
                None,
                Some(GitUnknownName::Reading)
            ),
        ]
    );
    for (value, concept) in [
        (ReviewName::NeedsDecision, "capability:account-closure"),
        (ReviewName::ChangedAfter, "capability:refund"),
        (ReviewName::Checked, "capability:cart"),
    ] {
        let mut request = ask("");
        request.filters = Some(SearchFilters {
            review: vec![value],
            ..SearchFilters::default()
        });
        let reply = searched(&names, &request, GitMarks::reading());
        assert_eq!(titles(&names, &reply), [concept], "{value:?}");
        assert_eq!(reply.total, 1);
    }
}

/// Storefront has no Git history and cites no code (acceptance 4): Changed reads No Git history
/// and Code changed Not compared yet, neither a number.
#[test]
fn storefront_without_history_says_why_changed_and_code_changed_have_no_count() {
    let (_, names) = held("samples/storefront");
    let git = GitMarks {
        changed: Err(GitUnknown::NoHistory),
        code_changed: Err(GitUnknown::NotCompared),
    };
    let mut request = ask("");
    request.count = Some(FilterKeyName::Changed);
    let reply = searched(&names, &request, git.clone());
    assert!(
        counted(&reply)
            .iter()
            .all(|(_, count, unknown)| count.is_none()
                && *unknown == Some(GitUnknownName::NoHistory))
    );
    request.count = Some(FilterKeyName::Review);
    let reply = searched(&names, &request, git);
    assert_eq!(
        counted(&reply).last(),
        Some(&(
            review(ReviewName::CodeChanged),
            None,
            Some(GitUnknownName::NotCompared)
        ))
    );
}

/// Domain › Payments keeps 15 with nothing typed and 11 with "payment" typed (the designer's
/// frames); the Domain pill lists every domain of the folder in its order.
#[test]
fn storefront_payments_keeps_fifteen_and_eleven_once_payment_is_typed() {
    let (_, names) = held("samples/storefront");
    let payments = FilterChoice::Domain("domain:payment".into());
    let count_of = |query: &str| {
        let mut request = ask(query);
        request.count = Some(FilterKeyName::Domain);
        let reply = searched(&names, &request, GitMarks::reading());
        let rows = counted(&reply);
        assert_eq!(rows.len(), 9, "every domain is listed");
        rows.into_iter()
            .find(|(value, ..)| *value == payments)
            .and_then(|(_, count, _)| count)
    };
    assert_eq!(count_of(""), Some(15));
    assert_eq!(count_of("payment"), Some(11));
    let mut request = ask("");
    request.filters = Some(SearchFilters {
        domains: vec!["domain:payment".into()],
        ..SearchFilters::default()
    });
    assert_eq!(searched(&names, &request, GitMarks::reading()).total, 15);
}

/// "An agent 86" beside a head of 86 (D4, acceptance 4): in this repository's map every concept
/// was written by an agent.
#[test]
fn every_concept_of_this_repository_was_created_by_an_agent() {
    let (_, names) = held("docs/ontology");
    let mut request = ask("");
    request.count = Some(FilterKeyName::CreatedBy);
    let reply = searched(&names, &request, GitMarks::reading());
    assert!(reply.concept_count > 0);
    assert_eq!(
        counted(&reply),
        [
            (
                FilterChoice::CreatedBy(CreatedByName::Agent),
                Some(reply.concept_count),
                None
            ),
            (
                FilterChoice::CreatedBy(CreatedByName::Person),
                Some(0),
                None
            ),
            (
                FilterChoice::CreatedBy(CreatedByName::Unknown),
                Some(0),
                None
            ),
        ]
    );
}

/// What the concept panel lists for `id`, as `readConceptReach` reads the map's model: a domain's
/// partner domains, any other concept's `depends` lines.
fn panel(model: &map_model::MapModel<'_>, id: &str) -> (BTreeSet<String>, BTreeSet<String>) {
    let ids = |list: Vec<&str>| list.into_iter().map(str::to_string).collect();
    if model.domains.iter().any(|domain| domain.id == id) {
        let partners = model.partners(id);
        return (
            ids(partners
                .needs
                .iter()
                .map(|partner| partner.domain)
                .collect()),
            ids(partners
                .used_by
                .iter()
                .map(|partner| partner.domain)
                .collect()),
        );
    }
    let depends = model
        .relations
        .iter()
        .filter(|relation| relation.kind == StatedKind::Depends);
    (
        ids(depends
            .clone()
            .filter(|r| r.from == id)
            .map(|r| r.to)
            .collect()),
        ids(depends.filter(|r| r.to == id).map(|r| r.from).collect()),
    )
}

/// The Relations filter keeps, each way, exactly the concepts the concept panel lists for the
/// selected concept, for every concept the map draws, on both folders.
#[test]
fn relations_keep_what_the_concept_panel_lists_each_way() {
    for path in ["samples/storefront", "docs/ontology"] {
        let (folder, names) = held(path);
        let rows = MapRows::held(folder.concepts(), folder.relations(), |row| &row.title);
        let graph = MapGraph::new(rows.concepts.clone(), rows.relations);
        let model = graph.model();
        let mut compared = 0;
        for concept in rows
            .concepts
            .iter()
            .filter(|concept| !matches!(concept.kind, map_model::ConceptKind::Project))
        {
            let (needs, needed_by) = panel(&model, &concept.id);
            for (direction, expected) in [
                (DirectionName::DependsOn, needs),
                (DirectionName::UsedBy, needed_by),
            ] {
                let mut request = ask("");
                request.filters = Some(SearchFilters {
                    relation: Some(RelationChoice {
                        concept: concept.id.to_string(),
                        directions: vec![direction],
                    }),
                    ..SearchFilters::default()
                });
                let reply = searched(&names, &request, GitMarks::reading());
                let kept: BTreeSet<String> = titles(&names, &reply).into_iter().collect();
                assert_eq!(kept, expected, "{path}: {} {direction:?}", concept.id);
                compared += usize::from(!expected.is_empty());
            }
        }
        assert!(compared > 10, "{path}: only {compared} lists were compared");
    }
}

/// A selected concept the folder no longer has narrows nothing and is told back as missing, so the
/// pill goes back to "select on map"; so is a domain that left.
#[test]
fn a_selected_concept_or_domain_the_folder_lost_widens_and_is_told_back() {
    let (_, names) = held("samples/storefront");
    let mut request = ask("");
    request.filters = Some(SearchFilters {
        domains: vec!["domain:gone".into()],
        relation: Some(RelationChoice {
            concept: "capability:gone".into(),
            directions: vec![DirectionName::UsedBy],
        }),
        ..SearchFilters::default()
    });
    request.count = Some(FilterKeyName::Relation);
    let reply = searched(&names, &request, GitMarks::reading());
    assert_eq!(reply.total, 125);
    assert_eq!(counted(&reply), []);
    let missing: Vec<(FilterChoice, SetAsideReason)> = reply
        .set_aside
        .iter()
        .map(|row| (row.value.clone(), row.reason))
        .collect();
    assert_eq!(
        missing,
        [
            (
                FilterChoice::Relation(DirectionName::UsedBy),
                SetAsideReason::Missing
            ),
            (
                FilterChoice::Domain("domain:gone".into()),
                SetAsideReason::Missing
            ),
        ]
    );
}

/// The offered row on a real folder: "payments" offers Domain › Payments with what it leaves, in
/// English and in Korean; a pasted id offers nothing.
#[test]
fn storefront_offers_payments_typed_in_either_language_and_never_for_an_id() {
    let (_, names) = held("samples/storefront");
    let offered = |query: &str| {
        let mut request = ask(query);
        request.offer = Some(Vec::new());
        searched(&names, &request, GitMarks::reading()).offered
    };
    let payments = OfferedRow {
        values: vec![FilterChoice::Domain("domain:payment".into())],
        count: 15,
        rest: String::new(),
    };
    assert_eq!(offered("payments"), Some(payments.clone()));
    assert_eq!(offered("\u{acb0}\u{c81c}"), Some(payments));
    assert_eq!(offered("domain:payment"), None);
}

/// A request that adds nothing is today's: the same rows, in the same order.
#[test]
fn a_request_without_filters_is_answered_as_today() {
    let (_, names) = held("samples/storefront");
    for query in ["", "pay", "\u{acb0}", "capability:refund", "zzz"] {
        let today = searched(&names, &ask(query), GitMarks::reading());
        let mut request = ask(query);
        request.filters = Some(SearchFilters::default());
        let filtered = searched(&names, &request, GitMarks::reading());
        assert_eq!(filtered.rows, today.rows, "{query}");
        assert_eq!(filtered.total, today.total);
    }
}

/// The JSON a page sends: a request with no addition reads as today's, a window outside 1, 7 and
/// 30 is refused, and a value is named by its key.
#[test]
fn the_page_names_filters_by_key_and_value() {
    let stamp = serde_json::json!({ "openId": 1, "revision": 1, "request": 1 });
    let plain: FilteredSearchRequest = serde_json::from_value(serde_json::json!({
        "stamp": stamp, "query": "pay", "kinds": [], "projectIds": [], "limit": 20
    }))
    .unwrap();
    assert!(plain.is_plain());
    let filtered: FilteredSearchRequest = serde_json::from_value(serde_json::json!({
        "stamp": stamp, "query": "", "kinds": [], "projectIds": [], "limit": 20,
        "filters": { "review": ["not-checked"], "changedDays": [7], "createdBy": ["agent"] },
        "count": "createdBy",
        "offer": [{ "value": { "key": "changed", "value": 7 }, "name": "Last 7d" }],
        "git": { "look": 2, "nowMs": 1_766_000_000_000_i64 }
    }))
    .unwrap();
    assert!(filtered.waits_for_git());
    assert!(
        serde_json::from_value::<FilteredSearchRequest>(serde_json::json!({
            "stamp": stamp, "query": "", "kinds": [], "projectIds": [], "limit": 20,
            "filters": { "changedDays": [3] }
        }))
        .is_err()
    );
    assert_eq!(
        serde_json::to_value(FilterChoice::Kind(crate::open_vault::snapshot::KindByName(
            name_match::wire::NodeKind::Capability
        )))
        .unwrap(),
        serde_json::json!({ "key": "kind", "value": "capability" })
    );
}
