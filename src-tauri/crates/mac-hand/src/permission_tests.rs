use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use hand_rules::wire::Permission;
use serde_json::{Value, json};
use tokio::runtime::{Builder, Runtime};

use super::*;
use crate::planted::{Does, PlantedDesk, PlantedHand, PlantedItem, as_asked, installed};
use crate::system_calls::installed_apps::InstalledApp;

fn notes() -> InstalledApp {
    installed("com.apple.notes", "Notes")
}

/// macOS says no to the first `refusals` asks of all.
fn desk(threads: &Runtime, refusals: usize) -> (PlantedDesk, Arc<AtomicUsize>) {
    let asked = Arc::new(AtomicUsize::new(0));
    let counted = asked.clone();
    let hand = PlantedHand::that(move |what| {
        if !matches!(what, AskOf::Permission { .. }) {
            return as_asked(what);
        }
        let is = if counted.fetch_add(1, Ordering::SeqCst) < refusals {
            Permission::Off
        } else {
            Permission::Allowed
        };
        Does::Tells(ToldOf::Permission { is })
    });
    let item = PlantedItem::default();
    let later = threads.handle();
    let desk = PlantedDesk::tried_beside(later, &[notes()], item, hand, Duration::ZERO);
    (desk, asked)
}

fn threads() -> Runtime {
    let threads = Builder::new_multi_thread().enable_time().build();
    threads.expect("a runtime")
}

fn waits_until(is_so: impl Fn() -> bool) {
    let until = Instant::now() + Duration::from_secs(20);
    while !is_so() {
        assert!(Instant::now() < until, "it never came");
        std::thread::yield_now();
    }
}

fn opens_the_page(desk: &PlantedDesk) {
    let done = desk.does("hand_permission_ask", &json!({}));
    assert_eq!(done, Ok(Value::Null));
}

#[test]
fn an_app_that_was_picked_is_checked_at_once() {
    let threads = threads();
    let (desk, _) = desk(&threads, 0);
    let picked = desk.does("hand_pick", &json!({ "id": "com.apple.notes" }));
    assert!(picked.is_ok(), "{picked:?}");
    waits_until(|| desk.present()["picks"][0]["permission"] == "allowed");
}

#[test]
fn the_switch_is_looked_for_until_it_is_on_and_no_longer() {
    let threads = threads();
    let (desk, asked) = desk(&threads, 4);
    opens_the_page(&desk);
    waits_until(|| asked.load(Ordering::SeqCst) == 5);
    waits_until(|| desk.desk.board().looks_for_the_switch_until.is_none());
    // One pressed again asks once, sees that it is on, and looks no more.
    opens_the_page(&desk);
    assert_eq!(asked.load(Ordering::SeqCst), 6);
    assert!(desk.desk.board().looks_for_the_switch_until.is_none());
}

#[test]
fn a_switch_that_stays_off_is_given_up() {
    let threads = threads();
    let (desk, asked) = desk(&threads, usize::MAX);
    opens_the_page(&desk);
    waits_until(|| desk.desk.board().looks_for_the_switch_until.is_none());
    assert!(asked.load(Ordering::SeqCst) > 2);
}
