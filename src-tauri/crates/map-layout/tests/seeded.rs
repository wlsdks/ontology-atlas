//! The placement a failed layout falls back to: every concept the settled layout places, in its
//! order, at a finite starting place; and `wire::answer` reaches it only from a panic or a number
//! that is not finite, never from a stop.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test file: a bad case should fail the test loudly"
)]

use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

use map_layout::wire::{
    answer, decode_reply, decode_request, encode_request, seeded_answer, Outcome, Reply, Request,
    WireError,
};
use map_layout::{layout_flat_graph, seeded_flat_layout, FlatLayout};

mod golden_input;

use golden_input::{read_case, Case, CASES};

fn never() -> bool {
    false
}

fn request_of(case: &Case) -> Request {
    Request {
        number: 11,
        tokens: case.tokens,
        frame: case.frame.clone(),
        model: case.model.clone(),
        order: case.order.clone(),
        pins: case.pins.clone(),
    }
}

fn seeded(case: &Case) -> FlatLayout {
    seeded_flat_layout(&case.model, &case.order, &case.tokens, case.frame.as_ref())
}

#[test]
fn the_seeded_placement_places_every_concept_of_the_settled_layout_in_its_order() {
    for &name in CASES {
        let case = read_case(name);
        let layout = seeded(&case);
        let ids: Vec<&str> = layout.positions.iter().map(|(id, _)| id.as_str()).collect();
        let expected: Vec<&str> = case.expected.ids.iter().map(String::as_str).collect();
        assert_eq!(ids, expected, "{name}: concepts or their order");
        for (id, p) in &layout.positions {
            assert!(
                (p.x as f32).is_finite() && (p.y as f32).is_finite(),
                "{name}: {id}"
            );
        }
        let placed: HashSet<&str> = layout.item_at.iter().map(|(id, _)| id.as_str()).collect();
        for c in &layout.clusters {
            assert!(c.footprint.is_finite(), "{name}: {}", c.domain_id);
            for item in &c.items {
                assert!(placed.contains(item.id.as_str()), "{name}: {}", item.id);
            }
        }
        assert!(
            layout.fitted_at.is_none() && !layout.compact_titles,
            "{name}"
        );
    }
}

/// The seeded placement's clusters and items are the settled layout's, in the same order, so the
/// map draws the same members and elements either way.
#[test]
fn the_seeded_placement_keeps_the_settled_clusters_and_their_item_order() {
    let case = read_case("repo-vault");
    let settled = layout_flat_graph(
        &case.model,
        &case.order,
        &case.tokens,
        case.pins.as_ref(),
        case.frame.as_ref(),
        1,
    );
    let seeded = seeded(&case);
    let shape = |l: &FlatLayout| {
        l.clusters
            .iter()
            .map(|c| (c.domain_id.clone(), c.items.clone()))
            .collect::<Vec<_>>()
    };
    assert_eq!(shape(&seeded), shape(&settled));
    assert_eq!(seeded.orphan_ids, settled.orphan_ids);
}

fn seeded_reply_of(bytes: &[u8]) -> Reply {
    let (request, ids) = decode_request(bytes).unwrap();
    let reply = decode_reply(&answer(bytes, 1, &never).unwrap(), &ids).unwrap();
    let layout = seeded_flat_layout(
        &request.model,
        &request.order,
        &request.tokens,
        request.frame.as_ref(),
    );
    assert_eq!(reply.outcome, Outcome::Seeded);
    let expected = Reply::of_layout(request.number, Outcome::Seeded, reply.duration_us, &layout);
    assert_eq!(reply, expected);
    reply
}

#[test]
fn a_layout_that_panics_is_answered_with_the_seeded_placement() {
    let case = read_case("repo-vault");
    let bytes = encode_request(&request_of(&case));
    let (request, ids) = decode_request(&bytes).unwrap();
    let panics = || -> bool { panic!("a layout made to fail") };
    let reply = decode_reply(&answer(&bytes, 6, &panics).unwrap(), &ids).unwrap();
    let expected = Reply::of_layout(
        request.number,
        Outcome::Seeded,
        reply.duration_us,
        &seeded(&case),
    );
    assert_eq!(reply, expected);
}

/// A far anchor 10^300 world units out pulls its member's spring to infinity, so ForceAtlas2
/// gives positions that are not finite; the seeded placement never reads the anchor reach.
#[test]
fn a_layout_that_gives_a_number_that_is_not_finite_is_answered_with_the_seeded_placement() {
    let case = read_case("repo-vault");
    let mut request = request_of(&case);
    assert!(
        !case.model.flows.is_empty() && !case.model.capability_dependencies.is_empty(),
        "the case needs partner domains and a dependency between domains"
    );
    request.tokens.anchor_reach = 1e300;
    let reply = seeded_reply_of(&encode_request(&request));
    assert!(!reply.positions.is_empty());
}

/// The stop panics the first time a cluster's worker asks it, after the domains' checks on the
/// caller's thread. The panic crosses back to `answer`, which replies seeded, and the other
/// workers end at their next check instead of laying out the clusters left.
#[test]
fn a_panic_on_a_cluster_thread_is_answered_seeded_and_ends_the_other_workers() {
    let case = read_case("synth-2000");
    let bytes = encode_request(&request_of(&case));
    let (request, ids) = decode_request(&bytes).unwrap();
    let caller = std::thread::current().id();
    let panicked = AtomicBool::new(false);
    let asked_after = AtomicUsize::new(0);
    let asked = || -> bool {
        if panicked.load(Ordering::SeqCst) {
            asked_after.fetch_add(1, Ordering::SeqCst);
            return false;
        }
        if std::thread::current().id() != caller {
            panicked.store(true, Ordering::SeqCst);
            panic!("a stop that fails on a cluster's thread");
        }
        false
    };
    let reply = decode_reply(&answer(&bytes, 6, &asked).unwrap(), &ids).unwrap();
    assert!(panicked.load(Ordering::SeqCst), "no worker asked");
    let expected = Reply::of_layout(
        request.number,
        Outcome::Seeded,
        reply.duration_us,
        &seeded(&case),
    );
    assert_eq!(reply, expected);
    let calls = AtomicUsize::new(0);
    let counted = || {
        calls.fetch_add(1, Ordering::Relaxed);
        false
    };
    answer(&bytes, 6, &counted).unwrap();
    let checks = calls.load(Ordering::Relaxed);
    let after = asked_after.load(Ordering::SeqCst);
    assert!(
        after * 20 < checks,
        "{after} checks after the panic, of {checks} in a whole layout"
    );
}

#[test]
fn the_seeded_answer_is_the_reply_a_failed_layout_gets() {
    let case = read_case("repo-vault");
    let bytes = encode_request(&request_of(&case));
    let (request, ids) = decode_request(&bytes).unwrap();
    let reply = decode_reply(&seeded_answer(&bytes).unwrap(), &ids).unwrap();
    let expected = Reply::of_layout(
        request.number,
        Outcome::Seeded,
        reply.duration_us,
        &seeded(&case),
    );
    assert_eq!(reply, expected);
}

#[test]
fn a_stopped_layout_is_answered_stopped_never_seeded() {
    let case = read_case("repo-vault");
    let bytes = encode_request(&request_of(&case));
    let stopped = || true;
    assert_eq!(answer(&bytes, 1, &stopped), Err(WireError::Stopped));
}
