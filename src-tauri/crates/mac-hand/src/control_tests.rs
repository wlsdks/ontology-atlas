use std::sync::mpsc::sync_channel;
use std::thread;
use std::time::{Duration, Instant};

use act_door::{Door, Turns};
use confined_files::fault_points::{Fault, FaultRun};
use hand_rules::seen::Outcome;
use hand_rules::wire::{AskOf, Permission, ToldOf};
use serde_json::json;
use tempfile::TempDir;
use turn_door::Turn;

use super::*;
use crate::planted::{
    Does, PlantedDesk, PlantedHand, PlantedItem, as_asked, changed, installed, picked,
};

const LONG: Duration = Duration::from_secs(20);
const APPS: [(&str, &str); 2] = [("com.apple.mail", "Mail"), ("com.apple.notes", "Notes")];

fn desk_in(folder: TempDir, picks: usize, hold: Duration) -> PlantedDesk {
    desk_with(folder, picks, PlantedHand::that(as_asked), hold)
}

fn desk_with(folder: TempDir, picks: usize, hand: PlantedHand, hold: Duration) -> PlantedDesk {
    let apps = APPS.map(|(id, name)| installed(id, name));
    let item = PlantedItem::with(apps[..picks].iter().map(picked));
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
fn an_agent_at_work_comes_before_a_question_and_the_question_is_marked_beside_it() {
    let folder = tempfile::tempdir().expect("a folder");
    let desk = desk_in(folder, 1, Duration::ZERO);
    let works = desk.turn(1);
    desk.looks(&works, "Mail");
    let asks = desk.turn(2);
    desk.looks(&asks, "Notes");
    let at_work = |shown: Option<Shows>| match shown {
        Some(Shows::Works { app, waits, .. }) => (app.name, waits),
        other => panic!("{other:?}"),
    };
    let mail = "Mail".to_owned();
    assert_eq!(at_work(shows(&desk)), (mail, Some(Waits::Answer)));
    desk.ends(&works);
    assert_eq!(
        shows(&desk),
        Some(Shows::Asks {
            app: app("Notes"),
            conversation: asks.of.id.to_string(),
        })
    );
}

/// The one in Mail can still press, so Off has to stay in reach.
#[test]
fn an_agent_at_work_comes_before_another_that_waits_for_macos() {
    let hand = PlantedHand::that(|what| match what {
        AskOf::Permission { app: Some(app), .. } if app.id.as_str() == "com.apple.notes" => {
            let is = Permission::ThisAppNot;
            Does::Tells(ToldOf::Permission { is })
        }
        _ => as_asked(what),
    });
    let folder = tempfile::tempdir().expect("a folder");
    let desk = desk_with(folder, 2, hand, Duration::ZERO);
    let works = desk.turn(1);
    desk.looks(&works, "Mail");
    desk.looks(&desk.turn(2), "Notes");
    let waits = Some(Waits::Permission);
    assert!(
        matches!(shows(&desk), Some(Shows::Works { app, waits: its, .. }) if app.name == "Mail" && its == waits)
    );
    desk.ends(&works);
    let is_waited_for = true;
    assert_eq!(shows(&desk), Some(Shows::NeedsPermission { is_waited_for }));
}

#[test]
fn an_act_that_is_with_the_helper_is_named_and_not_called_a_look() {
    with_an_act_out(|desk, _| {
        let sends = Step {
            act: Act::Press,
            on: "Send".to_owned(),
        };
        let Some(Shows::Works { did, .. }) = shows(desk) else {
            panic!("it works");
        };
        assert_eq!(did, Did::UnderWay(sends));
    });
}

/// Until the helper has answered, the app may still be pressed in, whoever ended the work.
#[test]
fn it_is_stopping_while_the_act_of_an_agent_that_may_do_no_more_is_with_the_helper() {
    for ends_early in [false, true] {
        with_an_act_out(|desk, turn| {
            assert!(matches!(shows(desk), Some(Shows::Works { .. })));
            let (its, turn) = (desk.desk.clone(), *turn);
            if ends_early {
                // It waits for the act before it writes down what the turn came to.
                thread::spawn(move || its.is_over(turn));
            } else {
                desk.stops(&turn);
            }
            waits_until(|| !matches!(shows(desk), Some(Shows::Works { .. })));
            assert_eq!(shows(desk), Some(Shows::Stops { app: app("Mail") }));
        });
    }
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

/// An agent presses in Mail, and the helper has not answered. It does once `then` has run.
fn with_an_act_out(then: impl FnOnce(&PlantedDesk, &Turn)) {
    let hand = PlantedHand::that(|what| match what {
        AskOf::Act { .. } => Does::Waits,
        _ => as_asked(what),
    });
    let folder = tempfile::tempdir().expect("a folder");
    let desk = desk_with(folder, 1, hand, LONG);
    let turn = desk.turn(1);
    desk.looks(&turn, "Mail");
    thread::scope(|scope| {
        scope.spawn(|| desk.presses(&turn, "Mail", "Send"));
        waits_until(|| desk.hand.waits().is_some());
        then(&desk, &turn);
        desk.hand.tells(changed(Outcome::Changed));
    });
}

fn waits_until(is_so: impl Fn() -> bool) {
    let until = Instant::now() + LONG;
    while !is_so() {
        assert!(Instant::now() < until, "it never came");
        thread::sleep(Duration::from_millis(5));
    }
}

/// The disk hangs from the first line of the act log on while `presses` runs, and answers once `then` has.
fn while_the_log_hangs(log: &TempDir, presses: impl FnOnce() + Send, then: impl FnOnce()) {
    let (hangs, hanging) = sync_channel(1);
    let (answers, answer) = sync_channel::<()>(0);
    let hangs = move || {
        let _ = hangs.send(());
        let _ = answer.recv();
    };
    let _slow = FaultRun::under(log.path(), 0, Fault::Meanwhile(Box::new(hangs)));
    thread::scope(|scope| {
        let answers = answers;
        scope.spawn(presses);
        hanging.recv_timeout(LONG).expect("the disk is asked");
        then();
        answers.send(()).expect("the disk waits");
    });
}

#[test]
fn what_runs_is_stopped_before_the_disk_takes_the_line_of_the_press() {
    for act in ["the control", "hand_turn_off", "hand_stop"] {
        let log = tempfile::tempdir().expect("a folder");
        let door = door_in(&log);
        with_an_act_out(|desk, turn| {
            let presses = || {
                if act == "the control" {
                    return desk.desk.person_turns_off(&door);
                }
                let input = match act {
                    "hand_stop" => json!({ "conversation": turn.of.id }),
                    _ => json!({}),
                };
                let acts = crate::planted::acts(&desk.desk, door.clone());
                let offer = acts.offer(act, &input).expect("it is offered");
                acts.pressed(&offer).expect("it is pressed");
            };
            while_the_log_hangs(&log, presses, || {
                assert!(desk.hand.lines().contains(&AskOf::Stop {}), "{act}");
                let said = if act == "hand_stop" {
                    "stopped_by_person\n"
                } else {
                    "turned_off\n"
                };
                let looks = desk.looks(turn, "Mail");
                assert!(looks.starts_with(said), "{act}: {looks}");
            });
            let stops = desk.hand.lines();
            let stops = stops.iter().filter(|line| **line == AskOf::Stop {}).count();
            assert_eq!(stops, 1, "{act}: once is enough");
            if act != "hand_stop" {
                assert_eq!(desk.present()["switch"]["isKept"], true);
            }
        });
    }
}

/// Another press turned it on between the two halves of Off.
#[test]
fn off_holds_though_it_was_turned_on_after_its_first_half() {
    let desk = desk_of(1);
    desk.desk.read_what_is_kept();
    desk.desk.stops_every_agent();
    let turned = desk.desk.board().switch.turned();
    assert_eq!(desk.desk.turns_on(turned), Ok(()));
    desk.desk.turns_off();
    assert_eq!(desk.present()["switch"]["isOn"], false);
    assert_eq!(desk.present()["switch"]["isKept"], true);
}

/// The line after the act is on its way to the disk as the person turns it off again.
#[test]
fn turned_on_and_off_again_it_is_not_said_that_it_could_not_be_turned_on() {
    let log = tempfile::tempdir().expect("a folder");
    let desk = desk_of(1);
    desk.desk.read_what_is_kept();
    let door = door_in(&log);
    let mut was_on = false;
    for skips in 0..12 {
        desk.desk.person_turns_off(&door);
        let its = desk.desk.clone();
        let (turns_off, told) = sync_channel(1);
        let meanwhile = move || {
            if its.board().switch.is_on() {
                its.stops_every_agent();
                its.turns_off();
                let _ = turns_off.send(());
            }
        };
        let slow = FaultRun::under(log.path(), skips, Fault::Meanwhile(Box::new(meanwhile)));
        desk.desk.person_turns_on(&door);
        drop(slow);
        if told.try_recv().is_ok() {
            was_on = true;
            let not = false;
            assert!(
                matches!(shows(&desk), Some(Shows::Off { did_not_turn_on, .. }) if did_not_turn_on == not)
            );
        }
    }
    assert!(was_on, "the disk was asked once more after it was on");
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
