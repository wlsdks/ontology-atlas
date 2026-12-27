use std::fs;
use std::path::Path;
use std::sync::mpsc::sync_channel;
use std::thread;
use std::time::{Duration, Instant};

use act_door::{Door, Turns};
use confined_files::fault_points::{Fault, FaultRun};
use hand_rules::seen::Outcome;
use hand_rules::wire::{AskOf, ToldOf};
use serde_json::{Value, json};
use turn_door::{AnswersTurn as _, AskedBy, Turn};

use super::*;
use crate::planted::{
    Does, PlantedDesk, PlantedHand, PlantedItem, acts, as_asked, changed, installed, picked, told,
};

const LONG: Duration = Duration::from_secs(20);
const APPS: [(&str, &str); 2] = [("com.apple.mail", "Mail"), ("com.apple.notes", "Notes")];

fn desk_of(hand: PlantedHand, picks: usize) -> PlantedDesk {
    desk_in(tempfile::tempdir().expect("a folder"), hand, picks)
}

fn desk_in(folder: tempfile::TempDir, hand: PlantedHand, picks: usize) -> PlantedDesk {
    let apps = APPS.map(|(id, name)| installed(id, name));
    let item = PlantedItem::with(apps[..picks].iter().map(picked));
    PlantedDesk::tried_in(folder, &apps, item, hand, LONG)
}

fn turn_off(desk: &PlantedDesk) {
    assert_eq!(desk.does("hand_turn_off", &json!({})), Ok(json!(null)));
}

fn turn_on(desk: &PlantedDesk) -> Result<Value, String> {
    desk.does("hand_turn_on", &json!({}))
}

fn switch(desk: &PlantedDesk) -> Value {
    desk.present()["switch"].take()
}

fn waits_until(is_so: impl Fn() -> bool) {
    let until = Instant::now() + LONG;
    while !is_so() {
        assert!(Instant::now() < until, "it never came");
        thread::sleep(Duration::from_millis(5));
    }
}

/// An act stays out until the test tells what became of it.
fn holds_its_act() -> PlantedHand {
    PlantedHand::that(|what| match what {
        AskOf::Act { .. } => Does::Waits,
        AskOf::Stop {} => Does::Tells(ToldOf::Stopped { sent: Some(3) }),
        _ => as_asked(what),
    })
}

fn again_in(folder: &Path) -> bool {
    Switch::as_left(Some(folder)).is_on()
}

#[test]
fn it_is_on_until_the_person_turns_it_off_and_stays_off_over_a_restart() {
    let desk = desk_of(PlantedHand::that(as_asked), 1);
    assert_eq!(
        switch(&desk),
        json!({ "isOn": true, "isKept": true, "stopped": null })
    );
    turn_off(&desk);
    assert_eq!(
        switch(&desk),
        json!({ "isOn": false, "isKept": true, "stopped": null })
    );
    assert!(!again_in(&desk.records()));
    assert_eq!(turn_on(&desk), Ok(json!(null)));
    assert_eq!(switch(&desk)["isOn"], true);
    assert!(again_in(&desk.records()));
}

#[test]
fn a_file_that_cannot_be_read_counts_as_off() {
    let folder = tempfile::tempdir().expect("a folder");
    let records = folder.path().join("hand");
    assert!(again_in(&records));
    let unreadable = FaultRun::unreadable(&records);
    assert!(!again_in(&records));
    drop(unreadable);
}

#[test]
fn a_newer_turned_off_file_is_kept_as_it_is() {
    let folder = tempfile::tempdir().expect("a folder");
    let file = folder.path().join("hand").join(FILE);
    let newer = r#"{"format":9,"isOn":true}"#;
    fs::create_dir_all(file.parent().expect("a folder")).expect("it is made");
    fs::write(&file, newer).expect("a file");
    let desk = desk_in(folder, PlantedHand::that(as_asked), 1);
    assert_eq!(switch(&desk)["isOn"], false);
    turn_off(&desk);
    assert_eq!(fs::read_to_string(&file).expect("it stands"), newer);
    // Until the person turns it on.
    assert_eq!(turn_on(&desk), Ok(json!(null)));
    assert!(again_in(&desk.records()));
}

#[test]
fn a_folder_in_its_place_counts_as_off() {
    let folder = tempfile::tempdir().expect("a folder");
    let records = folder.path().join("hand");
    fs::create_dir_all(records.join(FILE)).expect("a folder in its place");
    assert!(!again_in(&records));
}

#[test]
fn off_holds_for_this_run_where_the_disk_does_not_take_it_and_the_person_is_told() {
    let desk = desk_of(PlantedHand::that(as_asked), 1);
    let turn = desk.turn(1);
    let full = FaultRun::under(&desk.records(), 0, Fault::DiskFull);
    turn_off(&desk);
    drop(full);
    assert_eq!(
        switch(&desk),
        json!({ "isOn": false, "isKept": false, "stopped": null })
    );
    assert!(desk.looks(&turn, "Mail").starts_with("turned_off\n"));
    assert!(again_in(&desk.records()));
    // Pressed again it is tried again.
    turn_off(&desk);
    assert_eq!(switch(&desk)["isKept"], true);
    assert!(!again_in(&desk.records()));
}

/// The disk is full from the first line of the act log on.
#[test]
fn a_full_disk_holds_no_off_back_and_lets_nothing_be_turned_on() {
    let data = tempfile::tempdir().expect("a folder");
    let desk = desk_of(PlantedHand::that(as_asked), 1);
    let door = Door::with_log_in(data.path().to_path_buf(), Turns::shared_with_nobody());
    let acts = acts(&desk.desk, door);
    let pressed = |name: &str| acts.pressed(&acts.offer(name, &json!({}))?);
    let _full = FaultRun::under(data.path(), 0, Fault::DiskFull);
    let off = pressed("hand_turn_off").expect("it is turned off");
    assert_eq!(off[0]["isUnrecorded"], true);
    assert_eq!(switch(&desk)["isOn"], false);
    let on = pressed("hand_turn_on");
    assert!(format!("{on:?}").contains("cannot-record"), "{on:?}");
    assert_eq!(switch(&desk)["isOn"], false);
}

#[test]
fn on_is_not_claimed_until_it_is_kept() {
    let desk = desk_of(PlantedHand::that(as_asked), 1);
    turn_off(&desk);
    let fails = FaultRun::under(&desk.records(), 0, Fault::Fails);
    let refused = turn_on(&desk).expect_err("it was not kept");
    drop(fails);
    assert!(refused.contains("hand-on-not-kept"), "{refused}");
    assert_eq!(switch(&desk)["isOn"], false);
    assert!(
        desk.looks(&desk.turn(1), "Mail")
            .starts_with("turned_off\n")
    );
}

#[test]
fn off_refuses_every_tool_in_every_conversation_before_a_line_reaches_the_helper() {
    let desk = desk_of(PlantedHand::that(as_asked), 1);
    turn_off(&desk);
    let calls = [
        ("look", json!({ "app": "Mail" })),
        ("press", json!({ "app": "Mail", "part": "Send" })),
        (
            "write",
            json!({ "app": "Mail", "part": "To", "text": "milk" }),
        ),
        ("set", json!({ "app": "Mail", "part": "Flag", "on": true })),
        ("menu", json!({ "app": "Mail", "path": ["File", "Send"] })),
        ("key", json!({ "app": "Mail", "key": "enter" })),
    ];
    let lent: Vec<_> = desk.desk.tools();
    assert_eq!(lent.len(), calls.len());
    for number in [1, 2] {
        for by in [AskedBy::Person, AskedBy::App] {
            let turn = desk.turn_by(number, by);
            for (tool, arguments) in &calls {
                let said = told(&desk.desk, &turn, tool, arguments.clone());
                assert!(said.starts_with("turned_off\n"), "{tool}: {said}");
                assert!(said.contains("Only they can turn it on"), "{said}");
                assert!(said.contains("Do not try again"), "{said}");
            }
        }
    }
    assert!(desk.hand.lines().is_empty());
    assert_eq!(desk.present()["asks"], json!([]));
}

#[test]
fn no_tool_and_no_text_of_an_agent_turns_it_on() {
    let desk = desk_of(PlantedHand::that(as_asked), 1);
    turn_off(&desk);
    let turn = desk.turn(1);
    for tool in ["hand_turn_on", "turn_on", "look"] {
        let said = told(&desk.desk, &turn, tool, json!({ "app": "hand_turn_on" }));
        assert!(said.starts_with("turned_off\n"), "{said}");
    }
    let goes_on = json!({ "conversation": turn.of.id, "whileInFront": true });
    let _ = desk.does("hand_go_on", &goes_on);
    let lent = desk.desk.tools();
    assert!(lent.iter().all(|tool| !tool.name.contains("turn")));
    assert_eq!(switch(&desk)["isOn"], false);
    assert!(desk.looks(&turn, "Mail").starts_with("turned_off\n"));
}

/// The line before the act is on its way to a disk that hangs: the act was checked before Off, and would go
/// out after it.
#[test]
fn an_act_checked_before_off_does_not_go_out_after_it() {
    let desk = desk_of(PlantedHand::that(as_asked), 1);
    let turn = desk.turn(1);
    desk.looks(&turn, "Mail");
    let (hangs, hanging) = sync_channel(1);
    let (answers, answer) = sync_channel::<()>(0);
    let hangs = move || {
        let _ = hangs.send(());
        let _ = answer.recv();
    };
    let _slow = FaultRun::under(&desk.records(), 0, Fault::Meanwhile(Box::new(hangs)));
    let said = thread::scope(|scope| {
        let answers = answers;
        let press = scope.spawn(|| desk.presses(&turn, "Mail", "Send"));
        hanging.recv_timeout(LONG).expect("the line is on its way");
        turn_off(&desk);
        answers.send(()).expect("the disk waits");
        press.join().expect("it answers")
    });
    assert!(said.starts_with("turned_off\n"), "{said}");
    assert_eq!(desk.hand.acts(), 0);
}

/// Off comes between the last check of a look and its line to the helper.
#[test]
fn a_look_checked_before_off_does_not_go_out_after_it() {
    let desk = desk_of(PlantedHand::that(as_asked), 1);
    let mail = installed("com.apple.mail", "Mail");
    let look = AskOf::Look {
        app: mail.copy,
        requirement: String::new(),
    };
    let life = desk.desk.hand().wake().expect("a helper");
    turn_off(&desk);
    let sent = desk.desk.sends_for(Asker::Agent, life, look.clone());
    assert!(matches!(sent, Err(NoAnswer::TurnedOff)));
    let asked = desk.desk.asks_again(Asker::Agent, &look);
    assert_eq!(asked.err(), Some(NoAnswer::TurnedOff));
    let is_a_look = |line: &AskOf| matches!(line, AskOf::Look { .. });
    assert!(!desk.hand.lines().iter().any(is_a_look));
}

#[test]
fn off_stops_what_runs_and_the_state_names_the_act_that_was_out() {
    let desk = desk_of(holds_its_act(), 1);
    let turn = desk.turn(1);
    desk.looks(&turn, "Mail");
    thread::scope(|scope| {
        let press = scope.spawn(|| desk.presses(&turn, "Mail", "Send"));
        waits_until(|| desk.hand.waits().is_some());
        turn_off(&desk);
        assert!(desk.hand.lines().contains(&AskOf::Stop {}));
        // What became of it is still heard, so the helper is there.
        assert!(desk.desk.hand().living().is_some());
        let present = desk.present();
        let stopped = json!({ "conversation": turn.of.id, "app": { "id": "com.apple.mail", "name": "Mail" } });
        assert_eq!(present["switch"]["stopped"], stopped);
        assert_eq!(present["atWork"][0]["steps"][0]["became"], "sent");
        desk.hand.tells(changed(Outcome::Changed));
        assert!(press.join().expect("it answers").starts_with("changed\n"));
    });
    assert_eq!(desk.desk.hand().living(), None);
    desk.ends(&turn);
    let present = desk.present();
    assert_eq!(present["atWork"], json!([]));
    let record = &present["records"][0];
    assert_eq!(
        record["ending"],
        json!({ "kind": "stopped", "sent": "Send" })
    );
    assert_eq!(record["steps"][0]["became"], "changed");
}

#[test]
fn off_ends_the_helper_and_with_it_the_light_and_no_last_look_starts_it_anew() {
    let desk = desk_of(PlantedHand::that(as_asked), 2);
    let turns = [desk.turn(1), desk.turn(2)];
    for (turn, (_, app)) in turns.iter().zip(APPS) {
        desk.looks(turn, app);
        desk.presses(turn, app, "Send");
    }
    turn_off(&desk);
    assert_eq!(desk.desk.hand().living(), None);
    assert_eq!(switch(&desk)["stopped"]["app"]["name"], "Notes");
    for turn in &turns {
        desk.ends(turn);
    }
    assert_eq!(desk.desk.hand().living(), None);
    for record in desk.present()["records"].as_array().expect("records") {
        assert_eq!(record["ending"], json!({ "kind": "stopped", "sent": null }));
    }
}

#[test]
fn off_withdraws_every_open_question() {
    let desk = desk_of(PlantedHand::that(as_asked), 0);
    let turns = [desk.turn(1), desk.turn(2)];
    let said = thread::scope(|scope| {
        let looks = turns.each_ref().map(|turn| {
            let desk = &desk;
            scope.spawn(move || desk.looks(turn, "Mail"))
        });
        waits_until(|| {
            desk.present()["asks"]
                .as_array()
                .is_some_and(|asks| asks.len() == 2)
        });
        turn_off(&desk);
        looks.map(|look| look.join().expect("it answers"))
    });
    assert!(
        said.iter().all(|said| said.starts_with("turned_off\n")),
        "{said:?}"
    );
    let present = desk.present();
    assert_eq!(present["asks"], json!([]));
    assert!(desk.hand.lines().iter().all(|line| *line == AskOf::Stop {}));
}

#[test]
fn turned_on_again_what_was_stopped_waits_for_the_person_and_a_new_request_works() {
    let desk = desk_of(PlantedHand::that(as_asked), 1);
    let turn = desk.turn(1);
    desk.looks(&turn, "Mail");
    turn_off(&desk);
    assert_eq!(turn_on(&desk), Ok(json!(null)));
    assert_eq!(switch(&desk)["stopped"], json!(null));
    assert!(desk.looks(&turn, "Mail").starts_with("stopped_by_person\n"));
    let next: Turn = desk.turn(1);
    assert!(desk.looks(&next, "Mail").starts_with("looked\n"));
}

/// The file is being removed as the person presses Off: Off is the later word.
#[test]
fn off_pressed_while_it_is_being_turned_on_stands() {
    let desk = desk_of(PlantedHand::that(as_asked), 1);
    turn_off(&desk);
    let (hangs, hanging) = sync_channel(1);
    let (answers, answer) = sync_channel::<()>(0);
    let hangs = move || {
        let _ = hangs.send(());
        let _ = answer.recv();
    };
    let _slow = FaultRun::under(&desk.records(), 0, Fault::Meanwhile(Box::new(hangs)));
    thread::scope(|scope| {
        let answers = answers;
        let on = scope.spawn(|| turn_on(&desk));
        hanging.recv_timeout(LONG).expect("it is being removed");
        let before = desk.desk.board().switch.turned();
        let off = scope.spawn(|| turn_off(&desk));
        waits_until(|| desk.desk.board().switch.turned() > before);
        answers.send(()).expect("the disk waits");
        let refused = on.join().expect("it ends").expect_err("it stays off");
        assert!(refused.contains("hand-turned-off-again"), "{refused}");
        off.join().expect("it ends");
    });
    assert_eq!(switch(&desk)["isOn"], false);
    assert!(!again_in(&desk.records()));
}
