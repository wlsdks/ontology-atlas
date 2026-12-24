//! What two presses may not do at once, and which offers can be pressed.

use serde_json::json;

use crate::{Atlas, RUNTIME, endings};

#[test]
fn a_second_press_of_one_claim_is_busy_until_the_first_ends_and_its_offer_stands() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let slow = atlas.offer(1, "add-when-let-through");
    let next = atlas.offer(1, "add");
    let running = atlas.press(&slow);
    atlas.world.until_arrived(1);
    assert_eq!(atlas.pressed(&next), Err("act-busy"));
    atlas.world.let_through(1);
    RUNTIME.block_on(running).unwrap().unwrap();
    assert_eq!(endings(atlas.pressed(&next)), ["done"]);
}

#[test]
fn a_press_takes_all_its_claims_or_none() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let slow = atlas.offer_holding(1, "add-when-let-through", "shop");
    let both = atlas.offer_holding(1, "add", "shop-and-yard");
    let yard = atlas.offer_holding(1, "add", "yard");
    let running = atlas.press(&slow);
    atlas.world.until_arrived(1);
    assert_eq!(atlas.pressed(&both), Err("act-busy"), "the shop is taken");
    let free = endings(atlas.pressed(&yard));
    assert_eq!(free, ["done"], "the refused press kept nothing of the yard");
    atlas.world.let_through(1);
    RUNTIME.block_on(running).unwrap().unwrap();
    assert_eq!(endings(atlas.pressed(&both)), ["done"]);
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
    let unsaid = json!({ "isRefused": false });
    let first = atlas.offer_of("probe_alone", &unsaid);
    let second = atlas.offer_of("probe_alone", &unsaid);
    let other_holds_it = atlas.offer_holding(1, "add", "other-act");
    let elsewhere = atlas.offer(1, "add");
    let running = atlas.press(&first);
    atlas.world.until_arrived(1);
    assert_eq!(atlas.pressed(&second), Err("act-busy"));
    assert_eq!(atlas.pressed(&other_holds_it), Err("act-busy"));
    assert_eq!(endings(atlas.pressed(&elsewhere)), ["done"]);
    atlas.world.let_through(1);
    RUNTIME.block_on(running).unwrap().unwrap();
}

#[test]
fn an_empty_list_of_claims_is_the_act_alone_too() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let slow = atlas.offer_holding(1, "add-when-let-through", "nothing");
    let next = atlas.offer_holding(1, "add", "nothing");
    let running = atlas.press(&slow);
    atlas.world.until_arrived(1);
    assert_eq!(atlas.pressed(&next), Err("act-busy"));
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
