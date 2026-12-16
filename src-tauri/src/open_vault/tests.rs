use std::sync::Arc;

use super::OpenVaults;
use super::protocol::{OpenVaultError, OpenVaultIdentity, RequestKind, RequestStamp};
use super::search::NameFilterList;
use super::snapshot::{
    GraphSnapshot, NodeKind, PreparedSnapshot, SNAPSHOT_CHANGE_VERSION, SnapshotMessage,
    change_head, changed,
};

fn snapshot_of(nodes: usize) -> GraphSnapshot {
    GraphSnapshot {
        node_ids: (0..nodes).map(|node| format!("node-{node}")).collect(),
        node_kinds: vec![NodeKind::Domain; nodes],
        node_names: vec![Vec::new(); nodes],
        node_summaries: vec![String::new(); nodes],
        node_projects: vec![Vec::new(); nodes],
        ..GraphSnapshot::default()
    }
}

fn send(
    vaults: &OpenVaults,
    window: &str,
    open_id: u32,
    nodes: usize,
) -> Result<OpenVaultIdentity, OpenVaultError> {
    vaults.accept_snapshot(
        window,
        SnapshotMessage {
            open_id,
            snapshot: snapshot_of(nodes),
        },
    )
}

fn stamp(identity: OpenVaultIdentity, request: u32) -> RequestStamp {
    RequestStamp {
        open_id: identity.open_id,
        revision: identity.revision,
        request,
    }
}

#[test]
fn a_new_open_starts_at_revision_one_and_each_snapshot_adds_one() {
    let vaults = OpenVaults::default();
    let first = send(&vaults, "main", 0, 3).unwrap();
    assert_eq!(first.revision, 1);
    assert_ne!(first.open_id, 0);
    let second = send(&vaults, "main", first.open_id, 4).unwrap();
    assert_eq!(second.open_id, first.open_id);
    assert_eq!(second.revision, 2);
    let (snapshot, _) = vaults
        .begin_request("main", stamp(second, 1), RequestKind::Layout)
        .unwrap();
    assert_eq!(snapshot.concept_count(), 4);
}

#[test]
fn a_snapshot_for_a_replaced_open_or_another_window_is_refused() {
    let vaults = OpenVaults::default();
    let first = send(&vaults, "main", 0, 1).unwrap();
    let second = send(&vaults, "main", 0, 1).unwrap();
    assert_ne!(first.open_id, second.open_id);
    assert_eq!(
        send(&vaults, "main", first.open_id, 1),
        Err(OpenVaultError::StaleOpen)
    );
    assert_eq!(
        send(&vaults, "other", second.open_id, 1),
        Err(OpenVaultError::StaleOpen)
    );
}

#[test]
fn a_request_on_an_older_revision_or_another_open_is_refused() {
    let vaults = OpenVaults::default();
    let first = send(&vaults, "main", 0, 1).unwrap();
    let second = send(&vaults, "main", first.open_id, 1).unwrap();
    assert_eq!(
        vaults
            .begin_request("main", stamp(first, 1), RequestKind::Search)
            .err(),
        Some(OpenVaultError::StaleRevision)
    );
    let foreign = OpenVaultIdentity {
        open_id: second.open_id + 1,
        revision: second.revision,
    };
    assert_eq!(
        vaults
            .begin_request("main", stamp(foreign, 1), RequestKind::Search)
            .err(),
        Some(OpenVaultError::StaleOpen)
    );
    assert_eq!(
        vaults
            .begin_request("closed", stamp(second, 1), RequestKind::Search)
            .err(),
        Some(OpenVaultError::StaleOpen)
    );
}

#[test]
fn a_newer_request_cancels_an_older_one_of_its_own_kind_only() {
    for newer_kind in RequestKind::ALL {
        let vaults = OpenVaults::default();
        let open = send(&vaults, "main", 0, 1).unwrap();
        let older: Vec<_> = RequestKind::ALL
            .iter()
            .map(|&kind| {
                let (_, cancellation) = vaults.begin_request("main", stamp(open, 1), kind).unwrap();
                (kind, cancellation)
            })
            .collect();
        let (_, newer) = vaults
            .begin_request("main", stamp(open, 2), newer_kind)
            .unwrap();
        assert!(!newer.is_cancelled());
        for (kind, cancellation) in older {
            assert_eq!(
                cancellation.is_cancelled(),
                kind == newer_kind,
                "a {newer_kind:?} request moved a {kind:?} one"
            );
        }
    }
    // The two tree filters can be on screen together, so they must never share a kind.
    assert_ne!(
        NameFilterList::Concepts.request_kind(),
        NameFilterList::Documents.request_kind(),
        "the INDEX filter and the documents filter share a kind"
    );
    let vaults = OpenVaults::default();
    let open = send(&vaults, "main", 0, 1).unwrap();
    let (_, index) = vaults
        .begin_request(
            "main",
            stamp(open, 1),
            NameFilterList::Concepts.request_kind(),
        )
        .unwrap();
    let (_, documents) = vaults
        .begin_request(
            "main",
            stamp(open, 2),
            NameFilterList::Documents.request_kind(),
        )
        .unwrap();
    assert!(
        !index.is_cancelled(),
        "a documents filter cancelled the INDEX filter"
    );
    assert!(!documents.is_cancelled());
}

/// A ranking the old page sent just before a reload arrives after the new page has sent its folder:
/// it names the old open, so the new page's numbers, which start at 1 again, are still the newest.
#[test]
fn a_project_ranking_of_the_page_before_a_reload_never_outdates_the_new_page() {
    let vaults = OpenVaults::default();
    let old_page = send(&vaults, "main", 0, 1).unwrap();
    vaults.forget_window("main");
    let late = |vaults: &OpenVaults| {
        vaults
            .begin_request("main", stamp(old_page, 40), RequestKind::Projects)
            .err()
    };
    assert_eq!(late(&vaults), Some(OpenVaultError::StaleOpen));
    let new_page = send(&vaults, "main", 0, 1).unwrap();
    assert_eq!(late(&vaults), Some(OpenVaultError::StaleOpen));
    assert!(
        vaults
            .begin_request("main", stamp(new_page, 1), RequestKind::Projects)
            .is_ok()
    );
}

#[test]
fn a_request_that_arrives_after_a_newer_one_is_cancelled_at_once() {
    let vaults = OpenVaults::default();
    let open = send(&vaults, "main", 0, 1).unwrap();
    let _newer = vaults
        .begin_request("main", stamp(open, 5), RequestKind::Search)
        .unwrap();
    for late in [5, 4] {
        assert_eq!(
            vaults
                .begin_request("main", stamp(open, late), RequestKind::Search)
                .err(),
            Some(OpenVaultError::Cancelled)
        );
    }
}

#[test]
fn a_new_snapshot_of_the_same_open_does_not_cancel_a_running_layout() {
    let vaults = OpenVaults::default();
    let open = send(&vaults, "main", 0, 1).unwrap();
    let (asked_on, layout) = vaults
        .begin_request("main", stamp(open, 1), RequestKind::Layout)
        .unwrap();
    send(&vaults, "main", open.open_id, 2).unwrap();
    assert!(!layout.is_cancelled());
    assert_eq!(
        asked_on.concept_count(),
        1,
        "the running job lost its snapshot"
    );
}

#[test]
fn a_new_open_or_a_closed_window_cancels_every_job_of_the_old_open() {
    let vaults = OpenVaults::default();
    let open = send(&vaults, "main", 0, 1).unwrap();
    let (_, layout) = vaults
        .begin_request("main", stamp(open, 1), RequestKind::Layout)
        .unwrap();
    send(&vaults, "main", 0, 1).unwrap();
    assert!(layout.is_cancelled());

    let reopened = send(&vaults, "main", 0, 1).unwrap();
    let (snapshot, search) = vaults
        .begin_request("main", stamp(reopened, 1), RequestKind::Search)
        .unwrap();
    vaults.forget_window("main");
    assert!(search.is_cancelled());
    assert_eq!(
        Arc::strong_count(&snapshot),
        1,
        "the closed open kept its graph"
    );
    assert_eq!(
        send(&vaults, "main", reopened.open_id, 1),
        Err(OpenVaultError::StaleOpen)
    );
}

#[test]
fn windows_keep_separate_opens() {
    let vaults = OpenVaults::default();
    let main = send(&vaults, "main", 0, 1).unwrap();
    let other = send(&vaults, "other", 0, 2).unwrap();
    assert_ne!(main.open_id, other.open_id);
    let (_, main_layout) = vaults
        .begin_request("main", stamp(main, 1), RequestKind::Layout)
        .unwrap();
    vaults.forget_window("other");
    assert!(!main_layout.is_cancelled());
}

/// A change of `base` that removes its first `removed` concepts, as the page writes it.
fn change_body(base: OpenVaultIdentity, removed: u32) -> Vec<u8> {
    let mut body = vec![SNAPSHOT_CHANGE_VERSION];
    // No project ids, one concept splice, no document or project splices.
    for number in [base.open_id, base.revision, 0, 1, 0, removed, 0, 0, 0] {
        body.extend(number.to_le_bytes());
    }
    body
}

/// What `open_vault_snapshot` does with a change.
fn send_change(
    vaults: &OpenVaults,
    window: &str,
    body: &[u8],
) -> Result<OpenVaultIdentity, OpenVaultError> {
    let head = change_head(body)?.expect("the body is a change");
    let base = vaults.base_of(window, head)?;
    let names = changed(&base, body)?;
    vaults.accept_change(window, head, names)
}

fn names_of(vaults: &OpenVaults, identity: OpenVaultIdentity) -> Arc<PreparedSnapshot> {
    vaults
        .begin_request("main", stamp(identity, 1), RequestKind::Search)
        .unwrap()
        .0
}

#[test]
fn a_change_makes_the_next_revision_of_the_one_it_names() {
    let vaults = OpenVaults::default();
    let first = send(&vaults, "main", 0, 5).unwrap();
    let second = send_change(&vaults, "main", &change_body(first, 2)).unwrap();
    assert_eq!(second.open_id, first.open_id);
    assert_eq!(second.revision, 2);
    assert_eq!(names_of(&vaults, second).concept_count(), 3);
}

#[test]
fn a_change_on_the_wrong_base_or_out_of_shape_leaves_the_newest_revision_whole() {
    let vaults = OpenVaults::default();
    let first = send(&vaults, "main", 0, 5).unwrap();
    let second = send(&vaults, "main", first.open_id, 6).unwrap();
    let ahead = OpenVaultIdentity {
        revision: second.revision + 1,
        ..second
    };
    for (base, refusal) in [
        (first, OpenVaultError::StaleRevision),
        (ahead, OpenVaultError::StaleRevision),
        (
            OpenVaultIdentity {
                open_id: second.open_id + 1,
                ..second
            },
            OpenVaultError::StaleOpen,
        ),
    ] {
        assert_eq!(
            send_change(&vaults, "main", &change_body(base, 1)),
            Err(refusal)
        );
    }
    assert_eq!(
        send_change(&vaults, "other", &change_body(second, 1)),
        Err(OpenVaultError::StaleOpen)
    );
    let mut cut = change_body(second, 1);
    cut.pop();
    for malformed in [cut, change_body(second, 7), vec![SNAPSHOT_CHANGE_VERSION]] {
        assert_eq!(
            send_change(&vaults, "main", &malformed),
            Err(OpenVaultError::SnapshotMalformed)
        );
    }
    assert_eq!(names_of(&vaults, second).concept_count(), 6);
}

/// Another snapshot of the window arrives while a change is read off its lock.
#[test]
fn a_change_read_while_its_base_was_replaced_is_refused() {
    let vaults = OpenVaults::default();
    let first = send(&vaults, "main", 0, 5).unwrap();
    let body = change_body(first, 1);
    let head = change_head(&body).unwrap().unwrap();
    let names = changed(&vaults.base_of("main", head).unwrap(), &body).unwrap();
    let second = send(&vaults, "main", first.open_id, 9).unwrap();
    assert_eq!(
        vaults.accept_change("main", head, names),
        Err(OpenVaultError::StaleRevision)
    );
    assert_eq!(names_of(&vaults, second).concept_count(), 9);
}
