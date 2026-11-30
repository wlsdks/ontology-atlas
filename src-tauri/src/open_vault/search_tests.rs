use std::sync::Arc;

use super::{name_index_of, search_snapshot, SearchField, SearchRequest, SEARCH_LIMIT_MAX};
use crate::open_vault::protocol::{OpenVaultError, OpenVaultIdentity, RequestKind, RequestStamp};
use crate::open_vault::snapshot::{GraphSnapshot, NodeKind, SnapshotMessage};
use crate::open_vault::OpenVaults;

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
        ..GraphSnapshot::default()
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
fn a_revision_builds_its_name_index_once() {
    let first = Arc::new(shop());
    let again = name_index_of(&first);
    assert!(Arc::ptr_eq(&again, &name_index_of(&first)));
    let next = Arc::new(shop());
    assert!(!Arc::ptr_eq(&again, &name_index_of(&next)));
}
