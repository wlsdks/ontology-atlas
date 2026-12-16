use std::collections::BTreeMap;
use std::sync::Arc;

use name_match::SearchProject;
use serde::Deserialize;

use super::{
    NAME_QUERY_BYTES_MAX, NameFilterList, NameFilterRequest, ProjectSource, RankProjectsReply,
    RankProjectsRequest, SEARCH_LIMIT_MAX, SearchField, SearchRequest, SimilarTitleRequest,
    filter_names, prepared_of, rank_projects, search_snapshot, similar_title,
};
use crate::open_vault::OpenVaults;
use crate::open_vault::protocol::{OpenVaultError, OpenVaultIdentity, RequestKind, RequestStamp};
use crate::open_vault::snapshot::{
    GraphSnapshot, KindByName, NodeKind, SnapshotMessage, decode_snapshot,
};

/// A node as id, kind, names, summary and project positions.
type PlannedNode<'a> = (&'a str, NodeKind, &'a [&'a str], &'a str, &'a [u32]);

fn snapshot(nodes: &[PlannedNode<'_>]) -> GraphSnapshot {
    GraphSnapshot {
        node_ids: nodes.iter().map(|node| node.0.to_string()).collect(),
        node_kinds: nodes.iter().map(|node| node.1).collect(),
        node_names: nodes
            .iter()
            .map(|node| node.2.iter().map(|name| name.to_string()).collect())
            .collect(),
        node_summaries: nodes.iter().map(|node| node.3.to_string()).collect(),
        node_projects: nodes.iter().map(|node| node.4.to_vec()).collect(),
        project_ids: vec!["shop".into(), "ledger".into()],
        document_kinds: vec![NodeKind::Other; 2],
        document_slugs: vec!["notes/order".into(), "guides/checkout".into()],
        document_paths: vec!["notes/order.md".into(), "guides/checkout.md".into()],
        // "jumun meomo" (order notes) is the Korean display name of the first document.
        document_names: vec![
            vec![
                "Order notes".into(),
                "\u{c8fc}\u{bb38} \u{ba54}\u{baa8}".into(),
            ],
            vec!["Checkout guide".into()],
        ],
        projects: Vec::new(),
    }
}

fn shop() -> GraphSnapshot {
    snapshot(&[
        ("project:shop", NodeKind::Project, &["Shop"], "", &[0]),
        // "jumun" (order) is the Korean display name of the capability.
        (
            "capability:order",
            NodeKind::Capability,
            &["Order flow", "\u{c8fc}\u{bb38}"],
            "",
            &[0],
        ),
        (
            "element:checkout",
            NodeKind::Element,
            &["Checkout"],
            "Takes the order",
            &[1],
        ),
        (
            "document:notes",
            NodeKind::Document,
            &["Order notes"],
            "",
            &[],
        ),
    ])
}

fn request(query: &str, kinds: &[&str], project_ids: &[&str], request: u32) -> SearchRequest {
    request_of(query, kinds, project_ids, request)
}

fn request_of(query: &str, kinds: &[&str], project_ids: &[&str], request: u32) -> SearchRequest {
    SearchRequest {
        stamp: RequestStamp {
            open_id: 1,
            revision: 1,
            request,
        },
        query: query.into(),
        kinds: kinds.iter().map(|kind| kind.to_string()).collect(),
        project_ids: project_ids.iter().map(|id| id.to_string()).collect(),
        limit: 20,
    }
}

fn opened(vaults: &OpenVaults, graph: GraphSnapshot) -> OpenVaultIdentity {
    vaults
        .accept_snapshot(
            "main",
            SnapshotMessage {
                open_id: 0,
                snapshot: graph,
            },
        )
        .unwrap()
}

fn search(
    vaults: &OpenVaults,
    identity: OpenVaultIdentity,
    mut asked: SearchRequest,
) -> Result<super::SearchReply, OpenVaultError> {
    asked.stamp.open_id = identity.open_id;
    asked.stamp.revision = identity.revision;
    let (snapshot, cancellation) =
        vaults.begin_request("main", asked.stamp, RequestKind::Search)?;
    search_snapshot(&snapshot, &asked, &cancellation)
}

#[test]
fn a_search_ranks_the_snapshot_by_name_summary_and_kind_filter() {
    let vaults = OpenVaults::default();
    let identity = opened(&vaults, shop());
    let drawn = ["project", "domain", "capability", "element", "other"];
    let reply = search(&vaults, identity, request("order", &drawn, &[], 1)).unwrap();
    let rows: Vec<(u32, u8, Option<SearchField>)> = reply
        .rows
        .iter()
        .map(|row| {
            (
                row.node,
                row.score,
                row.matched.as_ref().map(|evidence| evidence.field),
            )
        })
        .collect();
    // The document is not drawn, so the kind filter leaves it out.
    assert_eq!(
        rows,
        [
            (1, 6, Some(SearchField::Name)),
            (2, 2, Some(SearchField::Summary))
        ]
    );
    assert_eq!(reply.stamp.revision, identity.revision);
    assert_eq!(reply.total_by_kind.get("capability"), Some(&1));

    // The display name is a name: its first syllable, half typed, finds the capability.
    let typed = search(
        &vaults,
        identity,
        request("\u{c8fc}", &drawn, &["ledger", "shop"], 2),
    )
    .unwrap();
    assert_eq!(typed.rows.first().map(|row| row.node), Some(1));
    let other_project = search(&vaults, identity, request("order", &[], &["ledger"], 3)).unwrap();
    assert_eq!(
        other_project
            .rows
            .iter()
            .map(|row| row.node)
            .collect::<Vec<_>>(),
        [2]
    );
}

#[test]
fn a_reply_holds_at_most_two_hundred_rows_and_counts_every_match() {
    let names: Vec<String> = (0..300)
        .map(|position| format!("Order {position}"))
        .collect();
    let nodes: Vec<(String, NodeKind, Vec<&str>)> = names
        .iter()
        .enumerate()
        .map(|(position, name)| {
            (
                format!("element:{position}"),
                NodeKind::Element,
                vec![name.as_str()],
            )
        })
        .collect();
    let graph = GraphSnapshot {
        node_ids: nodes.iter().map(|node| node.0.clone()).collect(),
        node_kinds: nodes.iter().map(|node| node.1).collect(),
        node_names: nodes
            .iter()
            .map(|node| node.2.iter().map(|name| name.to_string()).collect())
            .collect(),
        node_summaries: vec![String::new(); nodes.len()],
        node_projects: vec![Vec::new(); nodes.len()],
        ..GraphSnapshot::default()
    };
    let vaults = OpenVaults::default();
    let identity = opened(&vaults, graph);
    let mut asked = request("order", &[], &[], 1);
    asked.limit = 5000;
    let reply = search(&vaults, identity, asked).unwrap();
    assert_eq!(reply.rows.len(), SEARCH_LIMIT_MAX as usize);
    assert_eq!(reply.total, 300);
}

#[test]
fn a_newer_search_cancels_an_older_one_before_it_answers() {
    let vaults = OpenVaults::default();
    let identity = opened(&vaults, shop());
    let mut older = request("order", &[], &[], 1);
    older.stamp.open_id = identity.open_id;
    let (snapshot, older_cancellation) = vaults
        .begin_request("main", older.stamp, RequestKind::Search)
        .unwrap();
    let newer = search(&vaults, identity, request("shop", &[], &[], 2)).unwrap();
    assert_eq!(newer.rows.first().map(|row| row.node), Some(0));
    assert_eq!(
        search_snapshot(&snapshot, &older, &older_cancellation),
        Err(OpenVaultError::Cancelled)
    );
}

#[test]
fn a_revision_prepares_its_names_once() {
    let first = Arc::new(shop());
    let again = prepared_of(&first);
    assert!(Arc::ptr_eq(&again, &prepared_of(&first)));
    let next = Arc::new(shop());
    assert!(!Arc::ptr_eq(&again, &prepared_of(&next)));
}

fn stamp_of(identity: OpenVaultIdentity, request: u32) -> RequestStamp {
    RequestStamp {
        open_id: identity.open_id,
        revision: identity.revision,
        request,
    }
}

/// The reply bytes as flags, after checking the stamp and count they carry.
fn flags_of(reply: &[u8], stamp: RequestStamp, count: usize) -> Vec<bool> {
    let word = |at: usize| u32::from_le_bytes(reply[at..at + 4].try_into().unwrap());
    assert_eq!(
        [word(0), word(4), word(8), word(12)],
        [
            stamp.open_id,
            stamp.revision,
            stamp.request,
            u32::try_from(count).unwrap()
        ]
    );
    assert_eq!(reply.len(), 16 + count.div_ceil(8));
    (0..count)
        .map(|position| reply[16 + position / 8] & (1 << (position % 8)) != 0)
        .collect()
}

fn filter(
    vaults: &OpenVaults,
    identity: OpenVaultIdentity,
    list: NameFilterList,
    query: &str,
    request: u32,
) -> Result<Vec<u8>, OpenVaultError> {
    let asked = NameFilterRequest {
        stamp: stamp_of(identity, request),
        list,
        query: query.into(),
    };
    let (snapshot, cancellation) =
        vaults.begin_request("main", asked.stamp, list.request_kind())?;
    filter_names(&snapshot, &asked, &cancellation)
}

#[test]
fn a_name_filter_answers_a_bit_per_concept_or_document_of_the_revision() {
    let vaults = OpenVaults::default();
    let identity = opened(&vaults, shop());
    let concepts = filter(&vaults, identity, NameFilterList::Concepts, "order", 1).unwrap();
    // The checkout's summary says "order", which the INDEX rule does not read; the id slug does.
    assert_eq!(
        flags_of(&concepts, stamp_of(identity, 1), 4),
        [false, true, false, true]
    );
    let documents = filter(
        &vaults,
        identity,
        NameFilterList::Documents,
        "\u{c8fc}\u{bb38}",
        2,
    )
    .unwrap();
    assert_eq!(
        flags_of(&documents, stamp_of(identity, 2), 2),
        [true, false]
    );
    let by_path = filter(&vaults, identity, NameFilterList::Documents, "guides/", 3).unwrap();
    assert_eq!(flags_of(&by_path, stamp_of(identity, 3), 2), [false, true]);
}

/// The INDEX and the documents tree can be on screen together: a newer keystroke of one filter
/// cancels its own older one, never the other filter's or a search.
#[test]
fn a_newer_name_filter_cancels_an_older_one_of_its_list_only() {
    let vaults = OpenVaults::default();
    let identity = opened(&vaults, shop());
    let older = NameFilterRequest {
        stamp: stamp_of(identity, 1),
        list: NameFilterList::Concepts,
        query: "order".into(),
    };
    let (snapshot, older_cancellation) = vaults
        .begin_request("main", older.stamp, older.list.request_kind())
        .unwrap();
    let (_, search) = vaults
        .begin_request("main", stamp_of(identity, 1), RequestKind::Search)
        .unwrap();
    filter(&vaults, identity, NameFilterList::Documents, "order", 2).unwrap();
    assert!(
        filter_names(&snapshot, &older, &older_cancellation).is_ok(),
        "a documents filter cancelled the INDEX filter"
    );
    filter(&vaults, identity, NameFilterList::Concepts, "shop", 2).unwrap();
    assert_eq!(
        filter_names(&snapshot, &older, &older_cancellation),
        Err(OpenVaultError::Cancelled)
    );
    assert!(!search.is_cancelled());
}

#[test]
fn a_near_title_finds_a_concept_of_the_kind_asked() {
    let vaults = OpenVaults::default();
    let identity = opened(&vaults, shop());
    let ask = |title: &str, kind, request| {
        let asked = SimilarTitleRequest {
            stamp: stamp_of(identity, request),
            list: NameFilterList::Concepts,
            title: title.into(),
            kind: KindByName(kind),
        };
        let (snapshot, cancellation) = vaults
            .begin_request("main", asked.stamp, RequestKind::SimilarTitle)
            .unwrap();
        similar_title(&snapshot, &asked, &cancellation).unwrap()
    };
    let found = ask("ORDER  flow", NodeKind::Capability, 1);
    assert_eq!(found.stamp, stamp_of(identity, 1));
    assert_eq!(
        found.found.map(|found| (found.position, found.score)),
        Some((1, 1.0))
    );
    assert_eq!(ask("Order flow", NodeKind::Element, 2).found, None);
    assert_eq!(ask("Order flow", NodeKind::Other, 3).found, None);
}

/// A folder of `count` projects named "Ledger", the later ones updated later and the first ten of
/// every hundred hubs.
fn ledgers(count: u32) -> GraphSnapshot {
    GraphSnapshot {
        projects: (0..count)
            .map(|position| SearchProject {
                slug: format!("p-{position}"),
                name: format!("Ledger {position}"),
                updated_at_ms: Some(f64::from(position)),
                is_hub: position % 100 < 10,
                ..SearchProject::default()
            })
            .collect(),
        ..GraphSnapshot::default()
    }
}

fn rank(
    vaults: &OpenVaults,
    stamp: RequestStamp,
    query: &str,
    is_hub: Option<bool>,
    limit: u32,
) -> Result<RankProjectsReply, OpenVaultError> {
    let asked = RankProjectsRequest {
        stamp,
        query: query.into(),
        is_hub,
        limit,
    };
    let (snapshot, cancellation) =
        vaults.begin_request("main", asked.stamp, RequestKind::Projects)?;
    rank_projects(&snapshot, &asked, &cancellation)
}

#[test]
fn a_project_ranking_lists_the_newest_first_on_a_tie_and_counts_every_match() {
    let vaults = OpenVaults::default();
    let identity = opened(&vaults, ledgers(300));
    let reply = rank(&vaults, stamp_of(identity, 1), "ledger", None, 5000).unwrap();
    assert_eq!(reply.stamp, stamp_of(identity, 1));
    assert_eq!(
        (reply.rows.len(), reply.total),
        (SEARCH_LIMIT_MAX as usize, 300)
    );
    assert_eq!(reply.rows.first().map(|row| row.project), Some(299));
    assert_eq!(
        reply.rows.first().map(|row| (row.field, row.source)),
        Some((SearchField::Name, ProjectSource::Name))
    );
    let hubs = rank(&vaults, stamp_of(identity, 2), "ledger", Some(true), 2).unwrap();
    assert_eq!(
        hubs.rows.iter().map(|row| row.project).collect::<Vec<_>>(),
        [209, 208]
    );
    assert_eq!(hubs.total, 30);
    let empty = rank(&vaults, stamp_of(identity, 3), "  ", None, 20).unwrap();
    assert_eq!((empty.rows.len(), empty.total), (0, 0));
}

/// The projects are in the snapshot, so no folder has too many of them to be asked about.
#[test]
fn twenty_thousand_projects_are_ranked_as_one_list() {
    let vaults = OpenVaults::default();
    let identity = opened(&vaults, ledgers(20_000));
    let reply = rank(&vaults, stamp_of(identity, 1), "ledger", None, 3).unwrap();
    assert_eq!(reply.total, 20_000);
    assert_eq!(
        reply.rows.iter().map(|row| row.project).collect::<Vec<_>>(),
        [19_999, 19_998, 19_997]
    );
}

#[test]
fn a_project_ranking_asked_late_or_on_an_older_revision_is_refused() {
    let vaults = OpenVaults::default();
    let identity = opened(&vaults, ledgers(2));
    rank(&vaults, stamp_of(identity, 5), "ledger", None, 20).unwrap();
    assert_eq!(
        rank(&vaults, stamp_of(identity, 5), "ledger", None, 20).err(),
        Some(OpenVaultError::Cancelled)
    );
    vaults
        .accept_snapshot(
            "main",
            SnapshotMessage {
                open_id: identity.open_id,
                snapshot: ledgers(2),
            },
        )
        .unwrap();
    assert_eq!(
        rank(&vaults, stamp_of(identity, 6), "ledger", None, 20).err(),
        Some(OpenVaultError::StaleRevision)
    );
}

/// What `src/shared/lib/open-vault/search-parity-fixture.json` holds: the app's own concepts and
/// documents as the snapshot the WebView sends, and what the TypeScript matchers answered.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ParityFixture {
    chip_kinds: Vec<String>,
    result_limit: u32,
    concepts: Vec<serde_json::Value>,
    documents: Vec<serde_json::Value>,
    texts: Vec<String>,
    queries: Vec<ParityQuery>,
    similar: Vec<ParitySimilar>,
    project_cases: Vec<ProjectCase>,
    bytes_hex: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ParityPage {
    total: u32,
    total_by_kind: Vec<(String, u32)>,
    /// `[position, score, field code, text index]`.
    rows: Vec<(u32, u8, Option<u8>, Option<usize>)>,
}

#[derive(Deserialize)]
struct ParityQuery {
    query: String,
    /// One per chip set, chip set `mask` holding `chip_kinds[bit]` for every set bit.
    pages: Vec<ParityPage>,
    concepts: Vec<usize>,
    documents: Vec<usize>,
}

#[derive(Deserialize)]
struct ParitySimilar {
    title: String,
    kind: KindByName,
    found: Option<(u32, f64)>,
}

#[derive(Deserialize)]
struct ProjectCase {
    query: String,
    /// Per layer, `[card, score, source, text]` of the first twenty the palette lists.
    layers: BTreeMap<String, Vec<(u32, u8, String, String)>>,
}

fn parity_fixture() -> ParityFixture {
    serde_json::from_str(include_str!(
        "../../../src/shared/lib/open-vault/search-parity-fixture.json"
    ))
    .unwrap()
}

fn bytes_of(hex: &str) -> Vec<u8> {
    (0..hex.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(&hex[at..at + 2], 16).unwrap())
        .collect()
}

fn field_code(field: SearchField) -> u8 {
    match field {
        SearchField::Name => 0,
        SearchField::Summary => 1,
        SearchField::Id => 2,
    }
}

/// The kinds the palette sends with no chip pressed: every kind the map draws.
fn drawn_kinds() -> Vec<String> {
    NodeKind::ALL
        .iter()
        .filter(|kind| !matches!(kind, NodeKind::Document | NodeKind::VaultReadme))
        .map(|kind| kind.as_str().to_string())
        .collect()
}

/// A kind the snapshot cannot name travels as `other`, so its total counts there.
fn snapshot_totals(totals: &[(String, u32)]) -> BTreeMap<String, u32> {
    let mut by_kind = BTreeMap::new();
    for (kind, count) in totals {
        let known = NodeKind::ALL.iter().any(|named| named.as_str() == kind);
        let kind = if known { kind.clone() } else { "other".into() };
        *by_kind.entry(kind).or_insert(0) += count;
    }
    by_kind
}

/// The path the app runs, end to end: the WebView's snapshot bytes, decoded, prepared and asked
/// what each kind-chip set, tree filter and near-title check asks. The `unknown` chip lists the
/// concepts of that kind only since snapshot format 2.
#[test]
fn every_captured_question_is_answered_through_the_snapshot_as_typescript_answered_it() {
    let fixture = parity_fixture();
    let message = decode_snapshot(&bytes_of(&fixture.bytes_hex)).unwrap();
    let vaults = OpenVaults::default();
    let identity = opened(&vaults, message.snapshot);
    let mut request = 0;
    let mut next = || {
        request += 1;
        request
    };
    let mut differing = Vec::new();
    let (mut pages, mut unknown_rows) = (0, 0);
    for case in &fixture.queries {
        for (mask, expected) in case.pages.iter().enumerate() {
            let chips: Vec<String> = fixture
                .chip_kinds
                .iter()
                .enumerate()
                .filter(|(bit, _)| mask & (1 << bit) != 0)
                .map(|(_, kind)| kind.clone())
                .collect();
            let mut asked = request_of(&case.query, &[], &[], next());
            asked.kinds = if chips.is_empty() {
                drawn_kinds()
            } else {
                chips.clone()
            };
            asked.limit = fixture.result_limit;
            let reply = search(&vaults, identity, asked).unwrap();
            let rows: Vec<(u32, u8, Option<u8>, Option<&str>)> = reply
                .rows
                .iter()
                .map(|row| {
                    (
                        row.node,
                        row.score,
                        row.matched
                            .as_ref()
                            .map(|evidence| field_code(evidence.field)),
                        row.matched.as_ref().map(|evidence| evidence.text.as_str()),
                    )
                })
                .collect();
            let expected_rows: Vec<(u32, u8, Option<u8>, Option<&str>)> = expected
                .rows
                .iter()
                .map(|&(node, score, field, text)| {
                    (
                        node,
                        score,
                        field,
                        text.map(|text| fixture.texts[text].as_str()),
                    )
                })
                .collect();
            if chips == ["unknown"] {
                unknown_rows += rows.len();
            }
            pages += 1;
            if rows != expected_rows
                || reply.total != expected.total
                || reply.total_by_kind != snapshot_totals(&expected.total_by_kind)
            {
                differing.push(format!(
                    "{:?} with chips {chips:?}: rows {rows:?} expected {expected_rows:?}; total {} expected {}",
                    case.query, reply.total, expected.total
                ));
            }
        }
        for (list, expected, count) in [
            (
                NameFilterList::Concepts,
                &case.concepts,
                fixture.concepts.len(),
            ),
            (
                NameFilterList::Documents,
                &case.documents,
                fixture.documents.len(),
            ),
        ] {
            let number = next();
            let reply = filter(&vaults, identity, list, &case.query, number).unwrap();
            let kept: Vec<usize> = flags_of(&reply, stamp_of(identity, number), count)
                .iter()
                .enumerate()
                .filter_map(|(position, &kept)| kept.then_some(position))
                .collect();
            if &kept != expected {
                differing.push(format!(
                    "{:?} {list:?}: {kept:?} expected {expected:?}",
                    case.query
                ));
            }
        }
    }
    for probe in &fixture.similar {
        let asked = SimilarTitleRequest {
            stamp: stamp_of(identity, next()),
            list: NameFilterList::Concepts,
            title: probe.title.clone(),
            kind: probe.kind,
        };
        let (snapshot, cancellation) = vaults
            .begin_request("main", asked.stamp, RequestKind::SimilarTitle)
            .unwrap();
        let found = similar_title(&snapshot, &asked, &cancellation)
            .unwrap()
            .found
            .map(|found| (found.position, found.score));
        if found != probe.found {
            differing.push(format!(
                "near {:?}: {found:?} expected {:?}",
                probe.title, probe.found
            ));
        }
    }
    println!(
        "{pages} pages, {} filters, {} near-title probes; {} differ",
        fixture.queries.len() * 2,
        fixture.similar.len(),
        differing.len()
    );
    assert!(
        unknown_rows > 0,
        "no captured query lists a concept of kind unknown"
    );
    assert!(differing.is_empty(), "{}", differing.join("\n"));
}

/// A project page's palette names its layer, and the cut to twenty comes after that filter, so a
/// layer lists its own twenty even where they rank below twenty of another layer's.
#[test]
fn every_captured_project_search_ranks_each_layer_as_typescript_ranked_it() {
    let fixture = parity_fixture();
    let projects = decode_snapshot(&bytes_of(&fixture.bytes_hex))
        .unwrap()
        .snapshot
        .projects;
    let vaults = OpenVaults::default();
    let identity = opened(
        &vaults,
        GraphSnapshot {
            projects: projects.clone(),
            ..GraphSnapshot::default()
        },
    );
    let mut number = 0;
    let mut differing = Vec::new();
    for case in &fixture.project_cases {
        for (layer, expected) in &case.layers {
            let is_hub = match layer.as_str() {
                "hub" => Some(true),
                "non-hub" => Some(false),
                _ => None,
            };
            number += 1;
            let ranked: Vec<(u32, u8, String, String)> =
                rank(&vaults, stamp_of(identity, number), &case.query, is_hub, 20)
                    .unwrap()
                    .rows
                    .into_iter()
                    .map(|row| {
                        let source = serde_json::to_value(row.source).unwrap();
                        let source = source.as_str().unwrap().to_string();
                        (row.project, row.score, source, row.text)
                    })
                    .collect();
            if &ranked != expected {
                differing.push(format!(
                    "{:?} {layer}: {ranked:?} expected {expected:?}",
                    case.query
                ));
            }
        }
    }
    // A case where the first twenty of every card are all hubs, and the non-hub layer still lists
    // twenty of its own: a cut before the layer filter would have listed none of them.
    let crowded = fixture.project_cases.iter().any(|case| {
        case.layers["all"].len() == 20
            && case.layers["all"]
                .iter()
                .all(|row| projects[row.0 as usize].is_hub)
            && case.layers["non-hub"].len() == 20
    });
    assert!(
        crowded,
        "no case shows a layer's rows ranked below another layer's first twenty"
    );
    assert!(differing.is_empty(), "{}", differing.join("\n"));
}

fn mock_window() -> tauri::WebviewWindow<tauri::test::MockRuntime> {
    let app = tauri::test::mock_builder()
        .manage(OpenVaults::default())
        .invoke_handler(tauri::generate_handler![
            super::open_vault_name_filter,
            super::open_vault_similar_title
        ])
        .build(tauri::test::mock_context(tauri::test::noop_assets()))
        .unwrap();
    tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap()
}

fn invoke(
    window: &tauri::WebviewWindow<tauri::test::MockRuntime>,
    command: &str,
    body: tauri::ipc::InvokeBody,
) -> Result<tauri::ipc::InvokeResponseBody, serde_json::Value> {
    tauri::test::get_ipc_response(
        window,
        tauri::webview::InvokeRequest {
            cmd: command.into(),
            callback: tauri::ipc::CallbackFn(0),
            error: tauri::ipc::CallbackFn(1),
            // The app's own origin on each platform; another origin is refused by the ACL.
            url: if cfg!(windows) {
                "http://tauri.localhost"
            } else {
                "tauri://localhost"
            }
            .parse()
            .unwrap(),
            body,
            headers: Default::default(),
            invoke_key: tauri::test::INVOKE_KEY.to_string(),
        },
    )
}

fn refusal_of(answered: Result<tauri::ipc::InvokeResponseBody, serde_json::Value>) -> String {
    match answered {
        Err(serde_json::Value::String(code)) => code,
        other => panic!("not refused with a code: {:?}", other.ok()),
    }
}

/// A query or title one byte past the bound is refused before any snapshot is looked up: with no
/// folder open the bound alone answers `search-malformed`, the bound itself `stale-open`.
#[test]
fn a_query_or_title_past_the_bound_is_refused_before_it_is_read() {
    let window = mock_window();
    let at_bound = "a".repeat(NAME_QUERY_BYTES_MAX as usize);
    let past_bound = "a".repeat(NAME_QUERY_BYTES_MAX as usize + 1);
    let stamp = serde_json::json!({ "openId": 1, "revision": 1, "request": 1 });
    for (text, code) in [(&at_bound, "stale-open"), (&past_bound, "search-malformed")] {
        let filter =
            serde_json::json!({ "request": { "stamp": stamp, "list": "concepts", "query": text } });
        assert_eq!(
            refusal_of(invoke(
                &window,
                "open_vault_name_filter",
                tauri::ipc::InvokeBody::Json(filter)
            )),
            code
        );
        let similar = serde_json::json!({ "request": { "stamp": stamp, "list": "concepts", "title": text, "kind": "domain" } });
        assert_eq!(
            refusal_of(invoke(
                &window,
                "open_vault_similar_title",
                tauri::ipc::InvokeBody::Json(similar)
            )),
            code
        );
    }
}
