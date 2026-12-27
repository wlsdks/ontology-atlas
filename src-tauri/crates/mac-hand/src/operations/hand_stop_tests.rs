use std::fs;
use std::path::Path;
use std::sync::Mutex;
use std::sync::mpsc::sync_channel;
use std::thread;
use std::time::{Duration, Instant};

use act_door::{Door, Turns};
use confined_files::fault_points::{Fault, FaultRun};
use hand_rules::acts::HandAct;
use hand_rules::seen::Outcome;
use hand_rules::wire::{AskOf, ToldOf, Why};
use serde_json::{Value, json};
use test_acts::{Acts, Told};
use turn_door::{AskedBy, Turn};

use crate::planted::{
    Does, PlantedDesk, PlantedHand, PlantedItem, acts, as_asked, changed, installed, locked, picked,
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

/// Whatever is wrong with Atlas's own log, the agent presses nothing more.
#[test]
fn a_log_that_another_atlas_holds_holds_no_stop_back_and_lets_nothing_go_on() {
    let data = tempfile::tempdir().expect("a folder");
    let (desk, turn) = desk_with(PlantedHand::that(as_asked));
    let other = Door::with_log_in(data.path().to_path_buf(), Turns::shared_with_nobody());
    other.unended().expect("it takes the log");
    let acts = acts_with_log_in(&desk, data.path());
    let stopped = pressed(&acts, "hand_stop", &stop(&turn)).expect("it stops");
    assert_eq!(
        stopped,
        json!([{ "kind": "done", "did": { "sent": null }, "isUnrecorded": true }])
    );
    let goes_on = json!({ "conversation": turn.of.id, "whileInFront": false });
    let held = pressed(&acts, "hand_go_on", &goes_on);
    assert!(format!("{held:?}").contains("another-atlas"), "{held:?}");
    let told = desk.presses(&turn, "Mail", "보내기");
    assert!(told.starts_with("stopped_by_person\n"), "{told}");
}

/// The line before the act is on its way to a disk that hangs. The stop is through at once, and the act
/// does not go out once the disk has answered.
#[test]
fn a_stop_waits_for_no_disk_and_the_act_behind_it_does_not_go_out() {
    let (desk, turn) = desk_with(PlantedHand::that(as_asked));
    let (hangs, hanging) = sync_channel(1);
    let (answers, answer) = sync_channel::<()>(0);
    let hangs = move || {
        let _ = hangs.send(());
        let _ = answer.recv();
    };
    let _slow = FaultRun::under(&desk.records(), 0, Fault::Meanwhile(Box::new(hangs)));
    let told = thread::scope(|scope| {
        // Gone with this closure, so that a failure lets the press go on.
        let answers = answers;
        let press = scope.spawn(|| desk.presses(&turn, "Mail", "보내기"));
        hanging
            .recv_timeout(LONG)
            .expect("the line is on its way to the disk");
        let (stopped, stops) = sync_channel(1);
        let (desk, turn) = (&desk, &turn);
        scope.spawn(move || stopped.send(desk.stops(turn)));
        let sent = stops.recv_timeout(Duration::from_secs(5));
        assert_eq!(sent, Ok(json!(null)), "the stop waited for the disk");
        answers.send(()).expect("the disk waits");
        press.join().expect("it answers")
    });
    assert!(told.starts_with("stopped_by_person\n"), "{told}");
    assert_eq!(desk.hand.acts(), 0);
    desk.ends(&turn);
    let record = &desk.present()["records"][0];
    assert_eq!(record["ending"], json!({ "kind": "stopped", "sent": null }));
    assert_eq!(record["steps"], json!([]));
    let text = fs::read_to_string(desk.records().join("record.jsonl")).expect("a record");
    assert!(text.contains("\"unsent\":1"), "{text}");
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
        Ok(json!({ "send": true }))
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

/// The helper has said nothing of it, so nobody may say that it was kept back.
#[test]
fn a_helper_without_a_word_leaves_open_whether_the_act_went_out() {
    let hand = PlantedHand::that(move |what| match what {
        AskOf::Act { .. } => Does::Waits,
        AskOf::Stop {} => Does::Dies,
        _ => as_asked(what),
    });
    let (desk, turn) = desk_with(hand);
    while_a_press_is_out(&desk, &turn, || {
        assert_eq!(desk.stops(&turn), "보내기");
    });
}

#[test]
fn a_stop_over_two_apps_names_the_act_that_went_out_and_not_the_one_kept_back() {
    let apps = [
        installed("com.apple.mail", "Mail"),
        installed("com.apple.notes", "Notes"),
    ];
    // Mail's look is the second ask and its act the third; both of Notes come after them.
    let hand = holds_its_act(true);
    let desk = PlantedDesk::tried(
        &apps,
        PlantedItem::with(apps.iter().map(picked)),
        hand,
        LONG,
    );
    let turn = desk.turn(1);
    desk.looks(&turn, "Mail");
    while_a_press_is_out(&desk, &turn, || {
        let mut board = desk.desk.board();
        board.take_hand(&turn, &apps[1], 0);
        let work = board.works.of_mut(turn.of, &apps[1].copy.id);
        let work = work.expect("it has the hand");
        work.sent = Some((desk.desk.hand().living().expect("it lives"), 9));
        let run = work.run.as_mut().expect("a run");
        run.sent(run.next(&HandAct::Key { key: "up".into() }));
        drop(board);
        assert_eq!(desk.stops(&turn), "보내기");
        desk.hand.tells(changed(Outcome::Changed));
    });
}

/// The helper knows nothing of an opening: Atlas asks macOS for it itself.
#[test]
fn an_app_that_was_being_opened_is_named_whatever_the_helper_says_of_its_acts() {
    let notes = installed("com.apple.notes", "Notes");
    let hand = PlantedHand::that(|what| match what {
        AskOf::Look { .. } => Does::Tells(ToldOf::Refused {
            why: Why::NotRunning,
        }),
        AskOf::Stop {} => Does::Tells(ToldOf::Stopped { sent: Some(77) }),
        _ => as_asked(what),
    });
    let item = PlantedItem::with([picked(&notes)]);
    let desk = PlantedDesk::tried(&[notes], item, hand, LONG);
    let turn = desk.turn(1);
    let (opens, opening) = sync_channel(0);
    let (stopped, goes_on) = sync_channel::<()>(0);
    let goes_on = Mutex::new(goes_on);
    let holds = move || {
        opens.send(()).expect("somebody waits");
        locked(&goes_on).recv().is_ok()
    };
    assert!(desk.mac.opens.set(Box::new(holds)).is_ok());
    let told = thread::scope(|scope| {
        // Gone with this closure, so that a failure lets the look go on.
        let stopped = stopped;
        let look = scope.spawn(|| desk.looks(&turn, "Notes"));
        opening.recv_timeout(LONG).expect("it is opened");
        assert_eq!(desk.stops(&turn), "Notes");
        stopped.send(()).expect("it waits");
        look.join().expect("it answers")
    });
    assert!(told.starts_with("stopped_by_person\n"), "{told}");
    desk.ends(&turn);
    assert_eq!(
        desk.present()["records"][0]["ending"],
        json!({ "kind": "stopped", "sent": "Notes" })
    );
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
