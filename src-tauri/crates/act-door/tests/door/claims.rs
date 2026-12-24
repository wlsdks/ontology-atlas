//! What two changes may not do at once, who goes first, and which offers can be pressed.

use std::thread;
use std::time::{Duration, Instant};

use act_door::Claim;
use atlas_contract::DoorCode;
use serde_json::json;

use crate::world::World;
use crate::{Atlas, RUNTIME, endings};

const HANG_DETECTOR: Duration = Duration::from_secs(20);

impl Atlas {
    fn is_taken(&self, claim: Claim) -> bool {
        let asked = self.turns.now([claim]).map(drop);
        assert!(matches!(asked, Ok(()) | Err(DoorCode::Busy)), "{asked:?}");
        asked.is_err()
    }

    /// `probe_act` and `probe_alone`.
    fn are_acts_taken(&self) -> [bool; 2] {
        World::claims_of_the_acts().map(|claim| self.is_taken(claim))
    }

    fn is_yard_taken(&self) -> bool {
        self.is_taken(Claim::file(&self.world.place("yard.md")))
    }

    /// Of a press that claims the yard with what another holds: it waits as soon as the yard is taken.
    fn until_it_waits_for_shop_and_yard(&self) {
        let began = Instant::now();
        while !self.is_yard_taken() {
            assert!(began.elapsed() < HANG_DETECTOR, "it is not in line");
            thread::yield_now();
        }
    }
}

#[test]
fn a_press_waits_for_the_first_before_its_line_and_nobody_passes_it() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let slow = atlas.offer_holding(1, "add-when-let-through", "shop");
    let next = atlas.offer_holding(1, "add", "shop-and-yard");
    let elsewhere = atlas.offer_holding(1, "add", "other-act");
    let running = atlas.press(&slow);
    atlas.world.until_arrived(1);
    let waits = atlas.press(&next);
    atlas.until_it_waits_for_shop_and_yard();
    assert_eq!((atlas.log(), atlas.effects()), (vec!["will".into()], 0));
    assert_eq!(endings(atlas.pressed(&elsewhere)), ["done"]);
    atlas.world.let_through(1);
    for press in [running, waits] {
        assert_eq!(endings(RUNTIME.block_on(press).unwrap()), ["done"]);
    }
    assert_eq!(atlas.effects(), 3);
    assert!(!atlas.is_yard_taken(), "given back");
}

#[test]
fn what_the_first_press_changed_the_one_that_waited_for_it_sees() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let slow = atlas.offer_holding(1, "add-when-let-through", "shop");
    let next = atlas.offer_holding(1, "add", "shop-and-yard");
    let running = atlas.press(&slow);
    atlas.world.until_arrived(1);
    let waits = atlas.press(&next);
    atlas.until_it_waits_for_shop_and_yard();
    atlas.world.change_the_number();
    atlas.world.let_through(1);
    RUNTIME.block_on(running).unwrap().unwrap();
    let told = RUNTIME.block_on(waits).unwrap();
    assert_eq!(endings(told), ["target-changed"]);
    assert_eq!(atlas.effects(), 1);
}

#[test]
fn an_offer_pressed_twice_while_it_waits_changes_once() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let slow = atlas.offer_holding(1, "add-when-let-through", "shop");
    let next = atlas.offer_holding(1, "add", "shop-and-yard");
    let running = atlas.press(&slow);
    atlas.world.until_arrived(1);
    let both = [atlas.press(&next), atlas.press(&next)];
    atlas.until_it_waits_for_shop_and_yard();
    atlas.world.let_through(1);
    RUNTIME.block_on(running).unwrap().unwrap();
    for press in both {
        assert_eq!(endings(RUNTIME.block_on(press).unwrap()), ["done"]);
    }
    assert_eq!(atlas.effects(), 2, "the slow one and the next one");
}

#[test]
fn a_quit_sends_home_whoever_waits_and_writes_no_line_for_them() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let slow = atlas.offer_holding(1, "add-when-let-through", "shop");
    let next = atlas.offer_holding(1, "add", "shop-and-yard");
    let running = atlas.press(&slow);
    atlas.world.until_arrived(1);
    let waits = atlas.press(&next);
    atlas.until_it_waits_for_shop_and_yard();
    atlas.door.close();
    assert_eq!(RUNTIME.block_on(waits).unwrap(), Err("app-closing"));
    atlas.world.let_through(1);
    RUNTIME.block_on(running).unwrap().unwrap();
    assert_eq!(atlas.log(), ["will", "done"]);
}

#[test]
fn a_press_that_panics_gives_every_claim_back() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    for (does, told) in [
        ("panic-in-the-change", "unknown"),
        ("panic-in-the-look", "atlas-defect"),
        ("panic-as-it-is-forgotten", "done"),
    ] {
        let falls = atlas.offer_holding(1, does, "shop-and-yard");
        assert_eq!(endings(atlas.pressed(&falls)), [told], "{does}");
        for holds in ["shop", "yard"] {
            let offer = atlas.offer_holding(1, "add", holds);
            assert_eq!(endings(atlas.pressed(&offer)), ["done"], "{does}, {holds}");
        }
    }
}

#[test]
fn an_act_that_says_no_claim_runs_once_at_a_time() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let alone = atlas.offer_of("probe_alone", &json!({ "isRefused": false }));
    let elsewhere = atlas.offer(1, "add");
    let running = atlas.press(&alone);
    atlas.world.until_arrived(1);
    assert_eq!(atlas.are_acts_taken(), [false, true]);
    assert_eq!(endings(atlas.pressed(&elsewhere)), ["done"]);
    atlas.world.let_through(1);
    RUNTIME.block_on(running).unwrap().unwrap();
}

#[test]
fn an_empty_list_of_claims_is_the_act_alone_too() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let slow = atlas.offer_holding(1, "add-when-let-through", "nothing");
    let running = atlas.press(&slow);
    atlas.world.until_arrived(1);
    assert_eq!(atlas.are_acts_taken(), [true, false]);
    atlas.world.let_through(1);
    RUNTIME.block_on(running).unwrap().unwrap();
}

#[test]
fn an_id_no_offer_of_this_act_has_is_expired() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let mut offer = atlas.offer(1, "add");
    let mut unknown = offer.clone();
    unknown["id"] = json!("00000000-0000-4000-8000-000000000000");
    assert_eq!(atlas.pressed(&unknown), Err("offer-expired"));
    offer["act"] = json!("probe_alone");
    assert_eq!(atlas.pressed(&offer), Err("offer-expired"));
    offer["act"] = json!("probe_act");
    assert_eq!(endings(atlas.pressed(&offer)), ["done"]);
    offer["act"] = json!("probe_alone");
    assert_eq!(atlas.pressed(&offer), Err("offer-expired"), "once pressed");
}
