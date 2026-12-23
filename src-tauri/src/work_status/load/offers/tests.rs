use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use super::{MAX_OFFERS, OFFER_LIFE, Offers};
use crate::work_status::load::attribute::ToolGroup;
use crate::work_status::process_signal::StopTarget;
use machine_calls::process_key::ProcessKey;
use machine_facts::Birth;

const ROOT: &str = "/repo";
const JUST_UNDER_ITS_LIFE: Duration = OFFER_LIFE.saturating_sub(Duration::from_secs(1));

fn target(pid: u32) -> StopTarget {
    let birth = |pid: u32| Birth {
        key: ProcessKey::fixture_started(pid, u64::from(pid)),
        uid: 501,
    };
    StopTarget {
        pid,
        birth: birth(pid),
        parent: 21,
        name: "node".into(),
        folder: PathBuf::from(ROOT),
        ports: vec![5173],
        kind: ToolGroup::Node,
        session_pid: 20,
        session_birth: birth(20),
    }
}

#[test]
fn an_offer_goes_ten_minutes_after_it_was_last_made() {
    let mut offers = Offers::default();
    let root = Path::new(ROOT);
    let start = Instant::now();
    let id = offers.offer(root, target(22), start).id;
    let again = start + JUST_UNDER_ITS_LIFE;
    assert_eq!(offers.offer(root, target(22), again).id, id);
    let last_moment = again + JUST_UNDER_ITS_LIFE;
    assert!(offers.find(root, id, last_moment).is_some());
    assert!(offers.find(root, id, again + OFFER_LIFE).is_none());
    assert_ne!(offers.offer(root, target(22), again + OFFER_LIFE).id, id);
}

#[test]
fn a_server_with_another_fact_gets_another_number() {
    let mut offers = Offers::default();
    let root = Path::new(ROOT);
    let now = Instant::now();
    let id = offers.offer(root, target(22), now).id;
    let moved = StopTarget {
        folder: PathBuf::from("/repo/web"),
        ..target(22)
    };
    assert_ne!(offers.offer(root, moved, now).id, id);
    assert!(
        offers
            .find(root, id, now)
            .is_some_and(|held| held == target(22))
    );
}

#[test]
fn a_full_table_drops_the_offer_made_longest_ago() {
    let mut offers = Offers::default();
    let root = Path::new(ROOT);
    let now = Instant::now();
    let ids: Vec<u64> = (0..)
        .take(MAX_OFFERS)
        .map(|pid| offers.offer(root, target(100 + pid), now).id)
        .collect();
    offers.offer(root, target(100), now);
    offers.offer(root, target(99), now);
    assert_eq!(offers.held.len(), MAX_OFFERS);
    assert!(offers.find(root, ids[0], now).is_some());
    assert!(offers.find(root, ids[1], now).is_none());
}

/// Nobody asked about it again, so nothing of it stays; another repository's offers do.
#[test]
fn a_repository_s_offers_go_unless_another_ask_about_it_followed() {
    let mut offers = Offers::default();
    let (root, other) = (Path::new(ROOT), Path::new("/other"));
    let now = Instant::now();
    let id = offers.offer(root, target(22), now).id;
    let of_the_other = offers.offer(other, target(22), now).id;
    let first = offers.asked_about(root);
    let second = offers.asked_about(root);
    offers.asked_about(other);
    offers.let_go(root, first);
    assert!(offers.find(root, id, now).is_some());
    offers.let_go(root, second);
    assert!(offers.find(root, id, now).is_none());
    assert!(offers.find(other, of_the_other, now).is_some());
    assert!(offers.offer(root, target(22), now).id > of_the_other);
    assert_eq!(offers.last_asks.len(), 1);
}
