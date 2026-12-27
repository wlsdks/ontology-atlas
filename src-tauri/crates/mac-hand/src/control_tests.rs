use std::sync::mpsc::sync_channel;
use std::thread;
use std::time::Duration;

use act_door::{Door, Turns};
use confined_files::fault_points::{Fault, FaultRun};
use serde_json::json;
use tempfile::TempDir;

use super::*;
use crate::planted::{PlantedDesk, PlantedHand, PlantedItem, as_asked, installed, picked};

const LONG: Duration = Duration::from_secs(20);
const APPS: [(&str, &str); 2] = [("com.apple.mail", "Mail"), ("com.apple.notes", "Notes")];

fn desk_in(folder: TempDir, picks: usize, hold: Duration) -> PlantedDesk {
    let apps = APPS.map(|(id, name)| installed(id, name));
    let item = PlantedItem::with(apps[..picks].iter().map(picked));
    let hand = PlantedHand::that(as_asked);
    PlantedDesk::tried_in(folder, &apps, item, hand, hold)
}

fn desk_of(picks: usize) -> PlantedDesk {
    desk_in(tempfile::tempdir().expect("a folder"), picks, LONG)
}

fn shows(desk: &PlantedDesk) -> Option<Shows> {
    desk.desk.controls().borrow().clone()
}

fn door_in(folder: &TempDir) -> Door {
    Door::with_log_in(folder.path().to_path_buf(), Turns::shared_with_nobody())
}

fn app(name: &str) -> App {
    App {
        name: name.to_owned(),
        place: Some(format!("/Applications/{name}.app").into()),
    }
}

fn pressed(on: &str) -> Did {
    Did::Step(Step {
        act: Act::Press,
        on: on.to_owned(),
    })
}

fn sets(desk: &PlantedDesk, is_shown: bool) {
    let set = desk.does("hand_control_set", &json!({ "isShown": is_shown }));
    assert_eq!(set, Ok(json!(null)));
}

#[test]
fn it_comes_with_the_first_app_picked_and_is_there_from_the_next_start_on() {
    let desk = desk_of(0);
    assert_eq!(shows(&desk), None);
    let mut told = desk.desk.controls();
    desk.desk
        .pick(picked(&installed("com.apple.mail", "Mail")))
        .expect("it is picked");
    assert!(told.has_changed().expect("the desk is there"));
    assert_eq!(*told.borrow_and_update(), Some(Shows::AtRest));
    // The next one has read no pick yet.
    let next = Control::as_left(Some(&desk.records()));
    assert!(next.was_app_picked && next.is_set.is_shown);
}

#[test]
fn hidden_it_stays_hidden_and_the_hand_stays_as_it_was() {
    let desk = desk_of(1);
    desk.desk.read_what_is_kept();
    let turn = desk.turn(1);
    sets(&desk, false);
    assert_eq!(shows(&desk), None);
    assert_eq!(
        desk.present()["control"],
        json!({ "isShown": false, "hasKeys": false })
    );
    assert_eq!(desk.present()["switch"]["isOn"], true);
    desk.looks(&turn, "Mail");
    assert_eq!(shows(&desk), None, "also while an agent works");
    assert!(!Control::as_left(Some(&desk.records())).is_set.is_shown);
    sets(&desk, true);
    assert!(matches!(shows(&desk), Some(Shows::Works { .. })));
    assert!(Control::as_left(Some(&desk.records())).is_set.is_shown);
}

#[test]
fn a_hidden_control_that_is_not_kept_is_still_shown() {
    let desk = desk_of(1);
    desk.desk.read_what_is_kept();
    let full = FaultRun::under(&desk.records(), 0, Fault::DiskFull);
    let refused = desk.does("hand_control_set", &json!({ "isShown": false }));
    drop(full);
    assert!(format!("{refused:?}").contains("hand-control-not-kept"));
    assert_eq!(shows(&desk), Some(Shows::AtRest));
}

/// How the control is left where a file of a newer Atlas stands, which it leaves as it is.
fn left_with_a_newer(mark: Mark) -> Control {
    let folder = tempfile::tempdir().expect("a folder");
    let file = mark.place_in(folder.path());
    std::fs::write(&file, "2 of a newer Atlas").expect("it is written");
    mark.is_put(Some(folder.path())).expect("it stands");
    let kept = std::fs::read_to_string(&file).expect("it is there");
    assert_eq!(kept, "2 of a newer Atlas");
    Control::as_left(Some(folder.path()))
}

#[test]
fn a_newer_control_hidden_file_is_kept_as_it_is() {
    assert!(!left_with_a_newer(Mark::ControlHidden).is_set.is_shown);
}

#[test]
fn a_newer_app_picked_file_is_kept_as_it_is() {
    assert!(left_with_a_newer(Mark::AppPicked).was_app_picked);
}

#[test]
fn a_file_that_cannot_be_read_hides_nothing() {
    let folder = tempfile::tempdir().expect("a folder");
    let _unreadable = FaultRun::unreadable(folder.path());
    assert!(Control::as_left(Some(folder.path())).is_set.is_shown);
}

#[test]
fn it_names_what_an_agent_did_last_and_every_app_it_works_in() {
    let desk = desk_of(2);
    let turn = desk.turn(1);
    desk.looks(&turn, "Mail");
    let works = |shown: Option<Shows>| match shown {
        Some(Shows::Works {
            app, others, did, ..
        }) => (app, others, did),
        other => panic!("{other:?}"),
    };
    assert_eq!(works(shows(&desk)), (app("Mail"), vec![], Did::Nothing));
    desk.presses(&turn, "Mail", "Send");
    assert_eq!(works(shows(&desk)), (app("Mail"), vec![], pressed("Send")));
    desk.looks(&desk.turn(2), "Notes");
    let (first, others, _) = works(shows(&desk));
    let mut both = [first.name, others[0].name.clone()];
    both.sort();
    assert_eq!((both, others.len()), (["Mail".into(), "Notes".into()], 1));
    desk.stops(&turn);
    assert_eq!(works(shows(&desk)).0, app("Notes"), "a stopped one is none");
}

#[test]
fn a_question_comes_before_whatever_else_goes_on() {
    let folder = tempfile::tempdir().expect("a folder");
    let desk = desk_in(folder, 1, Duration::ZERO);
    desk.looks(&desk.turn(1), "Mail");
    let asks = desk.turn(2);
    desk.looks(&asks, "Notes");
    assert_eq!(
        shows(&desk),
        Some(Shows::Asks {
            app: app("Notes"),
            conversation: asks.of.id.to_string(),
        })
    );
}

#[test]
fn turned_off_it_says_how_far_the_agent_got_also_once_its_turn_is_over() {
    let log = tempfile::tempdir().expect("a folder");
    let desk = desk_of(1);
    let turn = desk.turn(1);
    desk.looks(&turn, "Mail");
    desk.presses(&turn, "Mail", "Send");
    desk.desk.person_turns_off(&door_in(&log));
    let off = Some(Shows::Off {
        is_kept: Some(true),
        stopped: Some((app("Mail"), pressed("Send"))),
        did_not_turn_on: false,
    });
    assert_eq!(shows(&desk), off);
    desk.ends(&turn);
    assert_eq!(shows(&desk), off);
    let lines = std::fs::read_dir(log.path()).expect("a folder").count();
    assert!(lines > 0, "the press has its line");
}

/// The disk hangs from the first line of the act log on, before the act itself is begun.
#[test]
fn off_holds_before_the_disk_takes_the_line_of_the_press() {
    let log = tempfile::tempdir().expect("a folder");
    let desk = desk_of(1);
    let turn = desk.turn(1);
    let door = door_in(&log);
    let (hangs, hanging) = sync_channel(1);
    let (answers, answer) = sync_channel::<()>(0);
    let hangs = move || {
        let _ = hangs.send(());
        let _ = answer.recv();
    };
    let _slow = FaultRun::under(log.path(), 0, Fault::Meanwhile(Box::new(hangs)));
    thread::scope(|scope| {
        let answers = answers;
        let off = scope.spawn(|| desk.desk.person_turns_off(&door));
        hanging.recv_timeout(LONG).expect("the disk is asked");
        assert!(matches!(shows(&desk), Some(Shows::Off { .. }) | None));
        assert_eq!(desk.present()["switch"]["isOn"], false);
        assert!(desk.looks(&turn, "Mail").starts_with("turned_off\n"));
        answers.send(()).expect("the disk waits");
        off.join().expect("it ends");
    });
    assert_eq!(desk.present()["switch"]["isKept"], true);
}

#[test]
fn off_holds_and_is_kept_where_no_act_is_begun_any_more() {
    let log = tempfile::tempdir().expect("a folder");
    let desk = desk_of(1);
    let door = door_in(&log);
    door.close();
    desk.desk.person_turns_off(&door);
    let switch = &desk.present()["switch"];
    assert_eq!(
        (&switch["isOn"], &switch["isKept"]),
        (&json!(false), &json!(true))
    );
}

#[test]
fn a_press_that_did_not_turn_it_on_is_told_until_it_is_on() {
    let log = tempfile::tempdir().expect("a folder");
    let desk = desk_of(1);
    desk.desk.read_what_is_kept();
    let door = door_in(&log);
    let is_told = || match shows(&desk) {
        Some(Shows::Off {
            did_not_turn_on, ..
        }) => did_not_turn_on,
        other => panic!("{other:?}"),
    };
    desk.desk.person_turns_off(&door);
    assert!(!is_told());
    let fails = FaultRun::under(&desk.records(), 0, Fault::Fails);
    desk.desk.person_turns_on(&door);
    drop(fails);
    assert!(is_told());
    desk.desk.person_turns_off(&door);
    assert!(!is_told(), "off is what they want now");
    desk.desk.person_turns_on(&door);
    assert_eq!(shows(&desk), Some(Shows::AtRest));
}

#[test]
fn a_permission_macos_took_away_is_asked_for_where_the_person_is() {
    let log = tempfile::tempdir().expect("a folder");
    let desk = desk_of(1);
    desk.desk.read_what_is_kept();
    desk.desk.board().set_permission_at_all(HandPermission::Off);
    let is_waited_for = false;
    assert_eq!(shows(&desk), Some(Shows::NeedsPermission { is_waited_for }));
    desk.desk.person_asks_for_permission(&door_in(&log));
    let opened = desk
        .mac
        .pages_opened
        .load(std::sync::atomic::Ordering::SeqCst);
    assert_eq!(opened, 1);
}
