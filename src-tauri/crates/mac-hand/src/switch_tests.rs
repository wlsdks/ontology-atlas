use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::sync::mpsc::sync_channel;
use std::thread;
use std::time::{Duration, Instant};

use act_door::{Door, Turns};
use confined_files::fault_points::{Fault, FaultRun};
use hand_rules::seen::Outcome;
use hand_rules::wire::{AskOf, ToldOf, Why};
use serde_json::{Value, json};
use turn_door::{AnswersTurn as _, AskedBy, Turn};

use super::*;
use crate::kept_item::NoItem;
use crate::planted::{
    Does, PlantedDesk, PlantedHand, PlantedItem, acts, as_asked, changed, installed, locked,
    picked, told,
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
    Switch::as_left(Some(folder), None, &NoItem).is_on()
}

/// Of an Atlas whose keychain says Off too.
fn signed_with(off: &PlantedItem) -> PlantedDesk {
    let apps = APPS.map(|(id, name)| installed(id, name));
    let item = PlantedItem::with([picked(&apps[0])]);
    let folder = tempfile::tempdir().expect("a folder");
    let hand = PlantedHand::that(as_asked);
    PlantedDesk::signed_in(folder, &apps, item, off, hand, LONG)
}

/// The same before the person has picked anything.
fn unpicked_with(off: &PlantedItem) -> PlantedDesk {
    let apps = APPS.map(|(id, name)| installed(id, name));
    let folder = tempfile::tempdir().expect("a folder");
    let hand = PlantedHand::that(as_asked);
    PlantedDesk::signed_in(folder, &apps, PlantedItem::default(), off, hand, LONG)
}

/// What the next Atlas says: on, and whether that is kept.
fn next(desk: &PlantedDesk, off: &PlantedItem) -> (bool, Option<bool>) {
    let told = Switch::as_left(Some(&desk.records()), Some(off), &desk.item).told();
    (told.is_on, told.is_kept)
}

fn text(item: &PlantedItem) -> Option<String> {
    locked(&item.text).clone()
}

/// The attack: the shell of the refused agent removes the file.
#[test]
fn whoever_removes_the_file_turns_nothing_on_while_the_item_says_off() {
    let off = PlantedItem::default();
    let desk = signed_with(&off);
    turn_off(&desk);
    assert_eq!(switch(&desk)["isKept"], true);
    let file = Mark::TurnedOff.place_in(&desk.records());
    fs::remove_file(&file).expect("the file stood");
    assert_eq!(next(&desk, &off), (false, Some(true)));
    assert_eq!(turn_on(&desk), Ok(json!(null)));
    assert_eq!(next(&desk, &off), (true, Some(true)));
}

#[test]
fn an_item_that_is_not_read_or_not_understood_counts_as_off() {
    let off = PlantedItem::default();
    let desk = signed_with(&off);
    off.fails.store(u32::MAX, Ordering::SeqCst);
    assert_eq!(next(&desk, &off), (false, Some(false)));
    off.fails.store(0, Ordering::SeqCst);
    for said in ["", "ON", r#"{"v":2}"#] {
        *locked(&off.text) = Some(said.into());
        assert_eq!(next(&desk, &off), (false, Some(true)), "{said:?}");
    }
}

/// Item and file are both gone. Only without picks may that be a first start.
#[test]
fn a_missing_item_counts_as_off_while_there_are_picks() {
    let off = PlantedItem::default();
    let desk = signed_with(&off);
    assert_eq!(next(&desk, &off), (false, Some(true)));
    desk.item.fails.store(1, Ordering::SeqCst);
    assert_eq!(next(&desk, &off), (false, Some(false)));
    *locked(&desk.item.text) = None;
    assert_eq!(next(&desk, &off), (true, Some(true)));
}

#[test]
fn the_first_pick_writes_on_and_says_so_where_it_is_not_kept() {
    let mail = picked(&installed("com.apple.mail", "Mail"));
    for takes_nothing in [false, true] {
        let off = PlantedItem::default();
        let desk = unpicked_with(&off);
        assert_eq!(switch(&desk)["isOn"], true);
        off.takes_nothing.store(takes_nothing, Ordering::SeqCst);
        desk.desk.pick(mail.clone()).expect("picked");
        assert_eq!(switch(&desk)["isOn"], true);
        assert_eq!(switch(&desk)["isKept"], !takes_nothing);
        assert_eq!(next(&desk, &off).0, !takes_nothing);
    }
    // What says off is not written over by a pick.
    let off = PlantedItem::default();
    let desk = unpicked_with(&off);
    turn_off(&desk);
    desk.desk.pick(mail.clone()).expect("picked");
    assert_eq!(text(&off).as_deref(), Some("off"));
    *locked(&off.text) = None;
    desk.desk.pick(mail).expect("picked");
    assert_eq!(text(&off), None);
}

/// Off comes while the keychain has not answered the pick, and is written after it.
#[test]
fn a_pick_does_not_say_of_an_off_pressed_meanwhile_that_it_is_kept() {
    let off = PlantedItem::default();
    let desk = unpicked_with(&off);
    let reads = off.reads.load(Ordering::SeqCst);
    let hangs = locked(&off.asks);
    thread::scope(|scope| {
        let hangs = hangs;
        let pick = scope.spawn(|| desk.desk.pick(picked(&installed("com.apple.mail", "Mail"))));
        waits_until(|| off.reads.load(Ordering::SeqCst) > reads);
        desk.desk.stops_every_agent();
        drop(hangs);
        pick.join().expect("it ends").expect("picked");
    });
    let told = switch(&desk);
    assert_eq!(
        (&told["isOn"], &told["isKept"]),
        (&json!(false), &json!(null))
    );
    turn_off(&desk);
    assert_eq!(switch(&desk)["isKept"], true);
    assert_eq!(next(&desk, &off), (false, Some(true)));
}

/// The keychain does not answer.
#[test]
fn the_file_says_off_before_the_keychain_has_answered() {
    let off = PlantedItem::default();
    let desk = signed_with(&off);
    let file = Mark::TurnedOff.place_in(&desk.records());
    let hangs = locked(&off.asks);
    thread::scope(|scope| {
        let hangs = hangs;
        scope.spawn(|| turn_off(&desk));
        waits_until(|| file.exists());
        assert_eq!(switch(&desk)["isKept"], json!(null));
        drop(hangs);
    });
    assert_eq!(switch(&desk)["isKept"], true);
}

/// The item took on, the file stays, and then the item takes nothing more.
#[test]
fn a_failed_on_that_leaves_the_item_at_on_is_not_said_to_be_kept_off() {
    let off = PlantedItem::default();
    let desk = signed_with(&off);
    turn_off(&desk);
    assert_eq!(switch(&desk)["isKept"], true);
    let takes_nothing = Arc::clone(&off.takes_nothing);
    let stops_taking = move || takes_nothing.store(true, Ordering::SeqCst);
    fs::remove_file(Mark::TurnedOff.place_in(&desk.records())).expect("it stood");
    fs::create_dir_all(Mark::TurnedOff.place_in(&desk.records())).expect("no file to remove");
    let _slow = FaultRun::under(&desk.records(), 0, Fault::Meanwhile(Box::new(stops_taking)));
    turn_on(&desk).expect_err("the file stays");
    assert_eq!(text(&off).as_deref(), Some("on"));
    let told = switch(&desk);
    assert_eq!(
        (&told["isOn"], &told["isKept"]),
        (&json!(false), &json!(false))
    );
}

#[test]
fn off_is_written_to_each_place_whatever_became_of_the_other() {
    let off = PlantedItem::default();
    let desk = signed_with(&off);
    assert_eq!(turn_on(&desk), Ok(json!(null)));
    let turn = desk.turn(1);
    let file = Mark::TurnedOff.place_in(&desk.records());
    off.takes_nothing.store(true, Ordering::SeqCst);
    turn_off(&desk);
    assert!(file.exists());
    // Whoever removes the file has it on again, so it is not said to be kept.
    assert_eq!(switch(&desk)["isKept"], false);
    assert_eq!(next(&desk, &off), (false, Some(false)));
    assert!(desk.looks(&turn, "Mail").starts_with("turned_off\n"));

    off.takes_nothing.store(false, Ordering::SeqCst);
    fs::remove_file(&file).expect("it stood");
    let full = FaultRun::under(&desk.records(), 0, Fault::DiskFull);
    turn_off(&desk);
    drop(full);
    assert!(!file.exists());
    assert_eq!(switch(&desk)["isKept"], true);
    assert_eq!(next(&desk, &off), (false, Some(true)));
}

#[test]
fn it_is_not_on_until_the_item_says_so_and_the_file_is_gone() {
    let off = PlantedItem::default();
    let desk = signed_with(&off);
    turn_off(&desk);
    let stays_off = |why: &str| {
        let refused = turn_on(&desk).expect_err(why);
        assert!(refused.contains("hand-on-not-kept"), "{refused}");
        assert_eq!(switch(&desk)["isOn"], false, "{why}");
        assert_eq!(text(&off).as_deref(), Some("off"), "{why}");
        assert!(Mark::TurnedOff.place_in(&desk.records()).exists(), "{why}");
    };
    off.takes_nothing.store(true, Ordering::SeqCst);
    stays_off("the item takes nothing");
    off.takes_nothing.store(false, Ordering::SeqCst);
    off.fails.store(1, Ordering::SeqCst);
    stays_off("the item took it and does not say so");
    let fails = FaultRun::under(&desk.records(), 0, Fault::Fails);
    stays_off("the file stays");
    drop(fails);
    assert_eq!(turn_on(&desk), Ok(json!(null)));
    assert_eq!(text(&off).as_deref(), Some("on"));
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
    let file = folder.path().join("hand").join("turned-off");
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
    fs::create_dir_all(records.join("turned-off")).expect("a folder in its place");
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

/// What it leaves is there as long as the trouble.
type Trouble = dyn Fn(&Path) -> Option<Door>;

#[test]
fn no_trouble_with_the_act_log_holds_off_back_and_each_lets_nothing_be_turned_on() {
    let cannot_be_made = |log: &Path| {
        fs::write(log, "a file where the folder would be").expect("a file");
        None
    };
    let is_held = |log: &Path| {
        let other = Door::with_log_in(log.to_path_buf(), Turns::shared_with_nobody());
        other.unended().expect("it takes the log");
        Some(other)
    };
    let troubles: [(&str, &Trouble); 2] = [
        ("cannot-record", &cannot_be_made),
        ("another-atlas", &is_held),
    ];
    for (code, trouble) in troubles {
        let data = tempfile::tempdir().expect("a folder");
        let log = data.path().join("app");
        let desk = desk_of(PlantedHand::that(as_asked), 1);
        let turn = desk.turn(1);
        let door = Door::with_log_in(log.clone(), Turns::shared_with_nobody());
        let acts = acts(&desk.desk, door);
        let pressed = |name: &str| acts.pressed(&acts.offer(name, &json!({}))?);
        let _trouble = trouble(&log);
        assert_eq!(
            pressed("hand_turn_off").expect("it is turned off"),
            json!([{ "kind": "done", "did": null, "isUnrecorded": true }])
        );
        assert_eq!(switch(&desk)["isOn"], false, "{code}");
        assert!(desk.looks(&turn, "Mail").starts_with("turned_off\n"));
        let on = pressed("hand_turn_on");
        assert!(format!("{on:?}").contains(code), "{on:?}");
        assert_eq!(switch(&desk)["isOn"], false, "{code}");
    }
}

#[test]
fn off_is_kept_where_its_place_cannot_be_read_or_is_not_said_to_be() {
    let desk = desk_of(PlantedHand::that(as_asked), 1);
    let unreadable = FaultRun::unreadable(&desk.records());
    turn_off(&desk);
    drop(unreadable);
    assert_eq!(
        switch(&desk)["isKept"],
        json!(Mark::TurnedOff.place_in(&desk.records()).exists())
    );
}

/// The refusal comes first, then the disk.
#[test]
fn off_is_not_said_to_be_kept_before_the_disk_has_answered() {
    let desk = desk_of(PlantedHand::that(as_asked), 1);
    let turn = desk.turn(1);
    let (hangs, hanging) = sync_channel(1);
    let (answers, answer) = sync_channel::<()>(0);
    let hangs = move || {
        let _ = hangs.send(());
        let _ = answer.recv();
    };
    // The disk did not take it the first time, which says nothing of the second.
    let full = FaultRun::under(&desk.records(), 0, Fault::DiskFull);
    turn_off(&desk);
    drop(full);
    assert_eq!(switch(&desk)["isKept"], false);
    let _slow = FaultRun::under(&desk.records(), 0, Fault::Meanwhile(Box::new(hangs)));
    thread::scope(|scope| {
        let answers = answers;
        let off = scope.spawn(|| turn_off(&desk));
        hanging.recv_timeout(LONG).expect("the disk is asked");
        assert_eq!(
            switch(&desk),
            json!({ "isOn": false, "isKept": null, "stopped": null })
        );
        assert!(desk.looks(&turn, "Mail").starts_with("turned_off\n"));
        answers.send(()).expect("the disk waits");
        off.join().expect("it ends");
    });
    assert_eq!(switch(&desk)["isKept"], true);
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

/// The helper is just starting as the person turns it off, so there is none to let go yet.
#[test]
fn a_helper_that_was_starting_is_let_go_too() {
    let desk = desk_of(PlantedHand::that(as_asked), 1);
    let desk_of_the_hand = desk.desk.clone();
    let turns_off = move || desk_of_the_hand.turns_off();
    assert!(desk.hand.starting.set(Box::new(turns_off)).is_ok());
    let said = desk.looks(&desk.turn(1), "Mail");
    assert!(said.starts_with("turned_off\n"), "{said}");
    assert_eq!(desk.desk.hand().living(), None);
}

/// Off goes through while macOS is asked, and the step says that nobody can tell what became of it.
#[test]
fn off_does_not_wait_for_macos_to_open_an_app() {
    let hand = PlantedHand::that(|what| match what {
        AskOf::Look { .. } => Does::Tells(ToldOf::Refused {
            why: Why::NotRunning,
        }),
        _ => as_asked(what),
    });
    let desk = desk_of(hand, 1);
    let turn = desk.turn(1);
    let its = desk.desk.clone();
    let opens = move || {
        its.turns_off();
        true
    };
    assert!(desk.mac.opens.set(Box::new(opens)).is_ok());
    let said = desk.looks(&turn, "Mail");
    assert!(said.starts_with("turned_off\n"), "{said}");
    assert_eq!(switch(&desk)["stopped"]["app"]["name"], "Mail");
    assert_eq!(desk.present()["atWork"][0]["steps"][0]["became"], "unknown");
}

/// Mail's act is with the helper, that of Notes waits behind it.
fn with_two_acts_out(then: impl FnOnce(&PlantedDesk)) {
    let hand = PlantedHand::that(|what| match what {
        AskOf::Act { .. } | AskOf::Stop {} => Does::Waits,
        _ => as_asked(what),
    });
    let desk = desk_of(hand, 2);
    let (mail, notes) = (desk.turn(1), desk.turn(2));
    desk.looks(&mail, "Mail");
    desk.looks(&notes, "Notes");
    thread::scope(|scope| {
        let ends = Ends(&desk);
        scope.spawn(|| desk.presses(&mail, "Mail", "Send"));
        waits_until(|| desk.hand.waits().is_some());
        let first = desk.hand.waits();
        thread::sleep(Duration::from_millis(20));
        scope.spawn(|| desk.presses(&notes, "Notes", "Save"));
        waits_until(|| desk.hand.waits() > first);
        then(&desk);
        drop(ends);
    });
}

/// Lets whoever waits for the helper go, a failure included.
struct Ends<'a>(&'a PlantedDesk);

impl Drop for Ends<'_> {
    fn drop(&mut self) {
        self.0.hand.dies();
    }
}

fn stopped_app(desk: &PlantedDesk) -> Value {
    switch(desk)["stopped"]["app"]["name"].take()
}

#[test]
fn of_two_acts_off_names_the_one_that_went_out_and_not_the_one_behind_it() {
    with_two_acts_out(|desk| {
        let (first, second) = desk.hand.two_waiting();
        thread::scope(|scope| {
            let off = scope.spawn(|| turn_off(desk));
            waits_until(|| desk.hand.waits() > Some(second));
            assert_eq!(stopped_app(desk), "Mail");
            desk.hand.tells(ToldOf::Stopped { sent: Some(first) });
            off.join().expect("it ends");
        });
        assert_eq!(stopped_app(desk), "Mail");
        desk.hand.tells(ToldOf::Refused { why: Why::Stopped });
        let steps = |n: usize| desk.present()["atWork"][n]["steps"].take();
        waits_until(|| steps(1) == json!([]));
        assert_eq!(stopped_app(desk), "Mail");
    });
}

#[test]
fn where_the_helper_says_that_another_act_went_out_off_names_that_one() {
    with_two_acts_out(|desk| {
        let (_, second) = desk.hand.two_waiting();
        thread::scope(|scope| {
            let off = scope.spawn(|| turn_off(desk));
            waits_until(|| desk.hand.waits() > Some(second));
            desk.hand.tells(ToldOf::Stopped { sent: Some(second) });
            off.join().expect("it ends");
        });
        assert_eq!(stopped_app(desk), "Notes");
    });
}

/// The helper kept back all it was asked for, so what was done before is what the person finds.
#[test]
fn an_act_that_was_kept_back_is_not_named() {
    let desk = desk_of(
        PlantedHand::that(|what| match what {
            AskOf::Act { act, .. } if format!("{act:?}").contains("Save") => Does::Waits,
            _ => as_asked(what),
        }),
        2,
    );
    let (mail, notes) = (desk.turn(1), desk.turn(2));
    desk.looks(&notes, "Notes");
    desk.presses(&notes, "Notes", "Send");
    thread::sleep(Duration::from_millis(5));
    desk.looks(&mail, "Mail");
    desk.presses(&mail, "Mail", "Send");
    thread::scope(|scope| {
        let ends = Ends(&desk);
        let save = scope.spawn(|| desk.presses(&notes, "Notes", "Save"));
        waits_until(|| desk.hand.waits().is_some());
        turn_off(&desk);
        desk.hand.tells(ToldOf::Refused { why: Why::Stopped });
        assert!(save.join().expect("it answers").starts_with("turned_off\n"));
        drop(ends);
    });
    assert_eq!(stopped_app(&desk), "Mail");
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
    // The page says so too, until the person lets it go on.
    let is_stopped = || desk.present()["atWork"][0]["isStopped"].take();
    assert_eq!(is_stopped(), true);
    let goes_on = json!({ "conversation": turn.of.id, "whileInFront": false });
    assert_eq!(
        desk.does("hand_go_on", &goes_on),
        Ok(json!({ "send": true }))
    );
    assert_eq!(is_stopped(), false);
    assert!(desk.looks(&turn, "Mail").starts_with("looked\n"));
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

/// On waits for its turn at the disk, and Off is pressed after it.
#[test]
fn on_does_not_overrule_an_off_that_was_pressed_after_it() {
    let desk = desk_of(PlantedHand::that(as_asked), 1);
    turn_off(&desk);
    let turned = desk.desk.board().switch.turned();
    turn_off(&desk);
    assert_eq!(desk.desk.turns_on(turned), Err(StillOff::TurnedOffAgain));
    assert_eq!(switch(&desk)["isOn"], false);
    assert!(!again_in(&desk.records()));
    thread::scope(|scope| {
        let held = desk.desk.switching();
        let on = scope.spawn(|| turn_on(&desk));
        // The door has cleared it by then; were it slower, it would be refused as well.
        thread::sleep(Duration::from_millis(300));
        let before = desk.desk.board().switch.turned();
        let off = scope.spawn(|| turn_off(&desk));
        waits_until(|| desk.desk.board().switch.turned() > before);
        drop(held);
        on.join().expect("it ends").expect_err("it stays off");
        off.join().expect("it ends");
    });
    assert_eq!(switch(&desk)["isOn"], false);
    assert!(!again_in(&desk.records()));
}
