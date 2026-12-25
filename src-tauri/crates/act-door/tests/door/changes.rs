//! An offer, its press, and what each target becomes.

use std::fs;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use act_door::{Claim, Turns};
use serde_json::{Value, json};

use crate::{Atlas, RUNTIME, endings, not_done};

#[test]
fn an_act_is_offered_pressed_and_logged_before_and_after() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let offer = atlas.offer(2, "add");
    assert_eq!(
        (&offer["act"], &offer["shown"]),
        (&json!("probe_act"), &json!(2))
    );
    assert_eq!((atlas.effects(), atlas.log().len()), (0, 0));
    let told = atlas.pressed(&offer).unwrap();
    assert_eq!(
        told,
        json!([{ "kind": "done", "did": 0 }, { "kind": "done", "did": 1 }])
    );
    assert_eq!(atlas.effects(), 2);

    let log = fs::read_to_string(data.path().join("app/acts.log")).unwrap();
    let mut lines: Vec<Value> = log
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    for line in &mut lines {
        let at = line.as_object_mut().unwrap().remove("at");
        assert!(at.unwrap().as_i64().unwrap() > 1_700_000_000_000);
    }
    let id = &offer["id"];
    assert_eq!(
        json!(lines),
        json!([
            { "v": 1, "id": id, "n": 0, "act": "probe_act", "will": { "n": 0, "saw": 0 } },
            { "v": 1, "id": id, "n": 0, "became": "done" },
            { "v": 1, "id": id, "n": 1, "act": "probe_act", "will": { "n": 1, "saw": 0 } },
            { "v": 1, "id": id, "n": 1, "became": "done" },
        ])
    );
}

#[test]
fn a_caller_hears_the_door_turn_to_each_target_and_how_it_ended() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let offer = atlas.offer(2, "add");
    let heard = Arc::new(Mutex::new(Vec::new()));
    let telling = Arc::clone(&heard);
    let press = atlas.press_telling(
        &offer,
        Box::new(move |step| telling.lock().unwrap().push(json!(step))),
    );
    RUNTIME.block_on(press).unwrap().unwrap();
    assert_eq!(
        json!(*heard.lock().unwrap()),
        json!([
            { "n": 0, "became": null },
            { "n": 0, "became": { "kind": "done", "did": 0 } },
            { "n": 1, "became": null },
            { "n": 1, "became": { "kind": "done", "did": 1 } },
        ])
    );
}

#[test]
fn a_caller_that_breaks_as_it_hears_a_step_changes_no_answer() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let offer = atlas.offer(2, "add");
    let press = atlas.press_telling(&offer, Box::new(|_| panic!("the page went away")));
    let told = RUNTIME.block_on(press).unwrap();
    assert_eq!(endings(told), ["done", "done"]);
    assert_eq!(atlas.effects(), 2);
}

#[test]
fn the_same_press_twice_is_one_change_with_one_answer() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let offer = atlas.offer(2, "add-when-let-through");
    let first = atlas.press(&offer);
    atlas.world.until_arrived(1);
    let second = atlas.press(&offer);
    atlas.world.let_through(2);
    let first = RUNTIME.block_on(first).unwrap();
    assert_eq!(first, RUNTIME.block_on(second).unwrap());
    assert_eq!(first, atlas.pressed(&offer), "and once more after its end");
    assert_eq!(endings(first), ["done", "done"]);
    assert_eq!(atlas.effects(), 2);
}

#[test]
fn a_change_is_carried_to_its_end_when_nobody_waits_for_it_any_more() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let offer = atlas.offer(4, "add-when-let-through");
    let waiting = atlas.press(&offer);
    atlas.world.until_arrived(2 - 1);
    waiting.abort();
    assert!(RUNTIME.block_on(waiting).unwrap_err().is_cancelled());
    atlas.world.let_through(4);
    assert_eq!(
        endings(atlas.pressed(&offer)),
        ["done"; 4],
        "[C6] a press ends with its caller: run it on a thread of the door's own"
    );
    assert_eq!(atlas.effects(), 4);
}

#[test]
fn what_changed_since_the_offer_is_left_alone() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let offer = atlas.offer(1, "add");
    atlas.world.change_the_number();
    let told = atlas.pressed(&offer).unwrap();
    let changed = not_done("target-changed", "changed", &json!({ "kind": "never" }));
    assert_eq!(told, json!([changed]));
    assert_eq!(atlas.effects(), 0);
    assert_eq!(atlas.log(), ["will", "target-changed"]);
}

#[test]
fn what_changed_while_its_line_was_written_is_left_alone() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let offer = atlas.offer(1, "change-the-number-in-the-line");
    assert_eq!(
        endings(atlas.pressed(&offer)),
        ["target-changed"],
        "[I5] a target that changed was changed all the same: look again after its line"
    );
    assert_eq!(atlas.effects(), 0);
}

#[test]
fn an_act_that_refuses_a_target_says_so_in_its_own_code() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let offer = atlas.offer_of("probe_alone", &json!({ "isRefused": true }));
    let told = atlas.pressed(&offer).unwrap();
    let refused = not_done("probe-refused", "outside", &json!({ "kind": "never" }));
    assert_eq!(told, json!([refused]));
    assert_eq!(atlas.log(), ["will", "probe-refused"]);
}

#[test]
fn a_target_nobody_can_tell_of_stops_no_other() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let offer = atlas.offer(2, "cannot-tell");
    assert_eq!(
        endings(atlas.pressed(&offer)),
        ["unknown", "unknown"],
        "[R-ERR-1] a change that may have happened was told as a failure"
    );
    assert_eq!(atlas.log(), ["will", "unknown", "will", "unknown"]);
}

#[test]
fn a_panic_in_a_change_ends_as_unknown_and_the_next_act_runs() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let offer = atlas.offer(2, "panic-in-the-change");
    let told = endings(atlas.pressed(&offer));
    assert_eq!(
        told,
        ["unknown", "atlas-defect"],
        "[R-ERR-8] a panic in one change took the answer of another"
    );
    let offer = atlas.offer(1, "add");
    assert_eq!(endings(atlas.pressed(&offer)), ["done"]);
}

#[test]
fn a_panic_before_the_change_is_known_to_have_changed_nothing() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let offer = atlas.offer(2, "panic-in-the-look");
    let told = endings(atlas.pressed(&offer));
    assert_eq!(told, ["atlas-defect", "atlas-defect"]);
    assert_eq!(atlas.log(), ["will", "atlas-defect"]);
}

#[test]
fn a_panic_in_what_the_log_says_costs_no_target_before_it_its_answer() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let offer = atlas.offer(3, "panic-in-the-line");
    let told = endings(atlas.pressed(&offer));
    assert_eq!(told, ["done", "atlas-defect", "atlas-defect"]);
    assert_eq!(atlas.effects(), 1);
    assert_eq!(atlas.log(), ["will", "done"]);
}

#[test]
fn a_panic_as_the_door_forgets_the_targets_costs_no_change_its_answer() {
    let data = tempfile::tempdir().unwrap();
    let atlas = Atlas::over(data.path());
    let offer = atlas.offer(3, "panic-as-it-is-forgotten");
    let told = atlas.pressed(&offer);
    assert_eq!(
        endings(told.clone()),
        ["done"; 3],
        "[R-ERR-8] a panic in one change took the answer of another"
    );
    assert_eq!((atlas.effects(), atlas.pressed(&offer)), (3, told));
}

#[test]
fn a_change_that_lets_others_have_their_turn_makes_the_rest_only_once_it_has_it_again() {
    for (gives_it_back, ends, effects) in [
        (true, ["done", "done"], 2),
        (false, ["unknown", "act-busy"], 0),
    ] {
        let data = tempfile::tempdir().unwrap();
        let turns = Turns::waiting_at_most(Duration::from_millis(20));
        let atlas = Atlas::with_turns(data.path(), turns.clone());
        let offer = atlas.offer_holding(2, "add-once-it-has-its-turn-again", "shop");
        let press = atlas.press(&offer);
        atlas.world.until_arrived(1);
        let shop = Claim::repository(&atlas.world.place("shop"));
        let others = turns.now([shop]).expect("the change let its turn go");
        if gives_it_back {
            drop(others);
            atlas.world.let_through(2);
            assert_eq!(endings(RUNTIME.block_on(press).unwrap()), ends);
        } else {
            atlas.world.let_through(2);
            assert_eq!(endings(RUNTIME.block_on(press).unwrap()), ends);
            drop(others);
        }
        assert_eq!(atlas.effects(), effects);
    }
}
