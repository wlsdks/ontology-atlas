use std::fs;
use std::path::Path;
use std::thread;
use std::time::{Duration, Instant};

use act_door::{Door, Turns};
use confined_files::fault_points::{Fault, FaultRun};
use hand_rules::seen::Outcome;
use hand_rules::wire::{AskOf, ToldOf, Why};
use serde_json::{Value, json};
use test_acts::{Acts, Told};
use turn_door::{AskedBy, Turn};

use crate::planted::{
    Does, PlantedDesk, PlantedHand, PlantedItem, acts, as_asked, changed, installed, picked,
};

const LONG: Duration = Duration::from_secs(20);

/// A helper whose act is out until the test tells what became of it, and which tells a stop so.
fn holds_its_act(says_it_went: bool) -> PlantedHand {
    // The permission is its first ask, the look its second and the act its third.
    let sent = says_it_went.then_some(3);
    PlantedHand::that(move |what| match what {
        AskOf::Act { .. } => Does::Waits,
        AskOf::Stop {} => Does::Tells(ToldOf::Stopped { sent }),
        _ => as_asked(what),
    })
}

fn desk_with(hand: PlantedHand) -> (PlantedDesk, Turn) {
    let mail = installed("com.apple.mail", "Mail");
    let item = PlantedItem::with([picked(&mail)]);
    let desk = PlantedDesk::tried(&[mail], item, hand, LONG);
    let turn = desk.turn(1);
    desk.looks(&turn, "Mail");
    (desk, turn)
}

/// Runs `then` while a press is out, and answers what the agent was told of it.
fn while_a_press_is_out(desk: &PlantedDesk, turn: &Turn, then: impl FnOnce()) -> String {
    thread::scope(|scope| {
        let press = scope.spawn(|| desk.presses(turn, "Mail", "보내기"));
        let until = Instant::now() + LONG;
        while desk.hand.waits().is_none() {
            assert!(Instant::now() < until, "no act went out");
            thread::sleep(Duration::from_millis(5));
        }
        then();
        press.join().expect("it answers")
    })
}

fn acts_with_log_in(desk: &PlantedDesk, data: &Path) -> Acts {
    let door = Door::with_log_in(data.to_path_buf(), Turns::shared_with_nobody());
    acts(&desk.desk, door)
}

fn pressed(acts: &Acts, name: &str, input: &Value) -> Told {
    acts.pressed(&acts.offer(name, input)?)
}

fn stop(turn: &Turn) -> Value {
    json!({ "conversation": turn.of.id })
}

#[test]
fn a_stop_tells_what_was_on_its_way_and_the_log_names_the_app_alone() {
    let data = tempfile::tempdir().expect("a folder");
    let (desk, turn) = desk_with(holds_its_act(true));
    let acts = acts_with_log_in(&desk, data.path());
    let told = while_a_press_is_out(&desk, &turn, || {
        let stopped = pressed(&acts, "hand_stop", &stop(&turn)).expect("it stops");
        let expected = json!([{ "kind": "done", "did": { "sent": "보내기" } }]);
        assert_eq!(stopped, expected);
        desk.hand.tells(changed(Outcome::Changed));
    });
    assert!(told.starts_with("changed\n"), "{told}");
    let log = fs::read_to_string(data.path().join("acts.log")).expect("a log");
    assert!(log.contains("hand_stop") && log.contains("com.apple.mail"));
    assert!(!log.contains("보내기"), "{log}");
}

/// The disk is full from the first operation of the act log on.
#[test]
fn a_full_disk_holds_no_stop_back_and_lets_nothing_go_on() {
    let data = tempfile::tempdir().expect("a folder");
    let (desk, turn) = desk_with(holds_its_act(true));
    let acts = acts_with_log_in(&desk, data.path());
    while_a_press_is_out(&desk, &turn, || {
        let _full = FaultRun::under(data.path(), 0, Fault::DiskFull);
        let goes_on = json!({ "conversation": turn.of.id, "whileInFront": true });
        let held = pressed(&acts, "hand_go_on", &goes_on);
        assert!(format!("{held:?}").contains("cannot-record"), "{held:?}");
        let stopped = pressed(&acts, "hand_stop", &stop(&turn)).expect("it stops");
        assert_eq!(
            stopped,
            json!([{ "kind": "done", "did": { "sent": "보내기" }, "isUnrecorded": true }])
        );
        desk.hand.tells(changed(Outcome::Changed));
    });
}

#[test]
fn a_press_after_a_stop_does_not_go_out_until_the_person_lets_it() {
    let (desk, turn) = desk_with(PlantedHand::that(as_asked));
    assert_eq!(desk.stops(&turn), json!(null));
    let is_stopped = |turn: &Turn| {
        let told = desk.presses(turn, "Mail", "보내기");
        assert!(told.starts_with("stopped_by_person\n"), "{told}");
        assert!(desk.looks(turn, "Mail").starts_with("stopped_by_person\n"));
    };
    is_stopped(&turn);
    desk.ends(&turn);
    let present = desk.present();
    let ending = &present["records"][0]["ending"];
    assert_eq!(*ending, json!({ "kind": "stopped", "sent": null }));
    assert_eq!(present["atWork"], json!([]));

    // What Atlas wrote is no word of the person's.
    let by_atlas = desk.turn_by(1, AskedBy::App);
    is_stopped(&by_atlas);
    let goes_on = json!({ "conversation": turn.of.id, "whileInFront": false });
    assert_eq!(
        desk.does("hand_go_on", &goes_on),
        Ok(json!({ "send": false }))
    );
    assert!(desk.looks(&by_atlas, "Mail").starts_with("looked\n"));
    desk.stops(&by_atlas);
    desk.ends(&by_atlas);
    assert_eq!(
        desk.does("hand_go_on", &goes_on),
        Ok(json!({ "send": true }))
    );
    let by_atlas = desk.turn_by(1, AskedBy::App);
    desk.looks(&by_atlas, "Mail");
    desk.stops(&by_atlas);
    assert!(desk.looks(&desk.turn(1), "Mail").starts_with("looked\n"));
    assert_eq!(desk.hand.acts(), 0);
}

#[test]
fn ten_presses_and_a_stop_after_the_third_send_three() {
    let (desk, turn) = desk_with(PlantedHand::that(as_asked));
    for n in 1..=10 {
        let told = desk.presses(&turn, "Mail", "보내기");
        let expected = if n > 3 {
            "stopped_by_person"
        } else {
            "changed"
        };
        assert!(told.starts_with(expected), "{n}: {told}");
        if n == 3 {
            desk.stops(&turn);
        }
    }
    assert_eq!(desk.hand.acts(), 3);
    desk.ends(&turn);
    let record = &desk.present()["records"][0];
    assert_eq!(record["steps"].as_array().map(Vec::len), Some(3));
    assert_eq!(record["ending"], json!({ "kind": "stopped", "sent": null }));
}

#[test]
fn the_ending_names_the_act_a_stop_came_too_late_for_and_its_step_tells_what_became() {
    let (desk, turn) = desk_with(holds_its_act(true));
    while_a_press_is_out(&desk, &turn, || {
        assert_eq!(desk.stops(&turn), "보내기");
        desk.hand.tells(changed(Outcome::Changed));
    });
    desk.ends(&turn);
    let record = &desk.present()["records"][0];
    assert_eq!(
        record["ending"],
        json!({ "kind": "stopped", "sent": "보내기" })
    );
    assert_eq!(record["steps"][0]["became"], "changed");
}

#[test]
fn an_act_the_helper_kept_back_for_a_stop_is_no_step() {
    let (desk, turn) = desk_with(holds_its_act(false));
    let told = while_a_press_is_out(&desk, &turn, || {
        assert_eq!(desk.stops(&turn), json!(null));
        desk.hand.tells(ToldOf::Refused { why: Why::Stopped });
    });
    assert!(told.starts_with("stopped_by_person\n"), "{told}");
    desk.ends(&turn);
    let record = &desk.present()["records"][0];
    assert_eq!(record["ending"], json!({ "kind": "stopped", "sent": null }));
    assert_eq!(record["steps"], json!([]));
}

#[test]
fn a_stop_takes_the_open_question_with_it() {
    let mail = installed("com.apple.mail", "Mail");
    let hand = PlantedHand::that(as_asked);
    let desk = PlantedDesk::tried(&[mail], PlantedItem::default(), hand, Duration::ZERO);
    let turn = desk.turn(1);
    desk.looks(&turn, "Mail");
    desk.stops(&turn);
    assert_eq!(desk.present()["asks"], json!([]));
    desk.ends(&turn);
    assert_eq!(desk.present()["atWork"], json!([]));
    assert!(desk.hand.lines().is_empty());
}
