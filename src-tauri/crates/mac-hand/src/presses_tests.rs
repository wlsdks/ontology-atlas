use std::fs;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, OnceLock};
use std::thread;

use hand_rules::acts::PartRef;
use hand_rules::seen::PartSeen;
use serde_json::{Value, json};
use turn_door::{AskedBy, Cancelled, Turn};

use super::*;
use crate::atlas_hand::Hand as _;
use crate::planted::{
    Does, PlantedDesk, PlantedHand, PlantedItem, as_asked, changed, installed, look, part, picked,
};
use crate::system_calls::installed_apps::InstalledApp;

fn notes() -> InstalledApp {
    installed("com.apple.notes", "Notes")
}

fn desk_with(
    act: impl Fn(&AskOf) -> Does + Send + Sync + 'static,
    hold: Duration,
) -> (PlantedDesk, Turn) {
    let hand = PlantedHand::that(move |what| match what {
        AskOf::Act { .. } => act(what),
        _ => as_asked(what),
    });
    let item = PlantedItem::with([picked(&notes())]);
    let desk = PlantedDesk::tried(&[notes()], item, hand, hold);
    let turn = desk.turn(1);
    desk.looks(&turn, "Notes");
    (desk, turn)
}

fn lines(desk: &PlantedDesk) -> Vec<Value> {
    let text = fs::read_to_string(desk.records().join("record.jsonl")).unwrap_or_default();
    let lines = text.lines().map(serde_json::from_str);
    lines.collect::<Result<_, _>>().expect("each line reads")
}

fn record(desk: &PlantedDesk, turn: &Turn) -> Value {
    desk.ends(turn);
    let mut present = desk.present();
    assert_eq!(present["atWork"], json!([]));
    present["records"][0].take()
}

#[test]
fn a_line_is_on_the_disk_before_the_act_goes_out_and_one_after_it() {
    let file = Arc::new(OnceLock::<std::path::PathBuf>::new());
    let found = Arc::new(OnceLock::new());
    let (reads, finds) = (Arc::clone(&file), Arc::clone(&found));
    let (desk, turn) = desk_with(
        move |_| {
            let held = fs::read_to_string(reads.get().expect("a place")).expect("a record");
            finds.set(held).expect("one act");
            Does::Tells(changed(Outcome::Changed))
        },
        Duration::ZERO,
    );
    file.set(desk.records().join("record.jsonl")).expect("once");
    desk.presses(&turn, "Notes", "Send");
    let before = found.get().expect("the act came");
    assert!(before.ends_with("\"became\":\"sent\"}}\n"), "{before}");
    assert_eq!(before.lines().count(), 2);
    let lines = lines(&desk);
    assert_eq!(lines[2]["step"]["became"], "changed");
    record(&desk, &turn);
}

#[test]
fn an_act_that_cannot_be_written_down_does_not_go_out() {
    let (desk, turn) = desk_with(as_asked, Duration::ZERO);
    let records = desk.records();
    desk.desk.board().file = None;
    fs::remove_dir_all(&records).expect("it goes");
    fs::write(&records, "in its place").expect("a file");
    let told = desk.presses(&turn, "Notes", "Send");
    assert!(
        told.starts_with("nothing_changed_yet\nNothing was done"),
        "{told}"
    );
    assert_eq!(desk.hand.acts(), 0);
}

#[test]
fn a_helper_that_dies_over_an_act_leaves_what_nobody_can_tell_and_nothing_is_sent_twice() {
    let (desk, turn) = desk_with(|_| Does::Dies, Duration::ZERO);
    let told = desk.presses(&turn, "Notes", "Send");
    assert!(told.starts_with("cannot_tell\n"), "{told}");
    assert!(told.contains("atlas-record: "));
    let again = desk.presses(&turn, "Notes", "Send");
    assert!(again.starts_with("look_first\n"), "{again}");
    assert_eq!(desk.hand.acts(), 1);
    assert_eq!(
        lines(&desk).last().expect("a line")["step"]["became"],
        "unknown"
    );
}

/// The next Atlas reads what the one that died had written.
#[test]
fn an_atlas_that_died_over_an_act_says_afterwards_that_nobody_can_tell() {
    let (desk, turn) = desk_with(|_| Does::Waits, Duration::ZERO);
    let mut call = None;
    thread::scope(|scope| {
        let press = scope.spawn(|| desk.presses(&turn, "Notes", "Send"));
        while desk.hand.waits().is_none() {
            thread::sleep(Duration::from_millis(5));
        }
        call = fs::read(desk.records().join("record.jsonl")).ok();
        desk.hand.dies();
        press.join().expect("it answers");
    });
    let folder = tempfile::tempdir().expect("a folder");
    fs::create_dir(folder.path().join("hand")).expect("a folder");
    let place = folder.path().join("hand/record.jsonl");
    fs::write(place, call.expect("a record")).expect("copied");
    let hand = PlantedHand::that(as_asked);
    let item = PlantedItem::with([picked(&notes())]);
    let next = PlantedDesk::tried_in(folder, &[notes()], item, hand, Duration::ZERO);
    next.desk.read_what_is_kept();
    let present = next.present();
    assert_eq!(present["records"][0]["ending"]["kind"], "cannot-tell");
    assert_eq!(present["records"][0]["steps"][0]["became"], "sent");
    assert_eq!(present["picks"][0]["last"]["ending"], "cannot-tell");
}

/// Whatever went wrong once the act was sent, as a part that is gone or an app that does not take it, comes
/// as an act nobody can tell of. Nothing may say then that nothing was done.
#[test]
fn an_act_that_failed_after_it_was_sent_stays_a_step_and_needs_a_new_look() {
    let failed = |_: &AskOf| {
        let ToldOf::Act { seen, .. } = changed(Outcome::Unknown) else {
            return Does::Dies;
        };
        Does::Tells(ToldOf::Act {
            text: String::new(),
            seen: ActSeen {
                as_asked: AsAsked::Unknown,
                part: None,
                new: Vec::new(),
                after: None,
                ..seen
            },
        })
    };
    let (desk, turn) = desk_with(failed, Duration::ZERO);
    let told = desk.presses(&turn, "Notes", "Send");
    assert!(told.starts_with("cannot_tell\n"), "{told}");
    assert!(!told.contains("Nothing was done"), "{told}");
    assert!(told.contains("atlas-record: "), "{told}");
    let again = desk.presses(&turn, "Notes", "Send");
    assert!(again.starts_with("look_first\n"), "{again}");
    assert_eq!(desk.hand.acts(), 1);
    let steps = record(&desk, &turn)["steps"].take();
    assert_eq!(steps.as_array().map(Vec::len), Some(1));
    assert_eq!(steps[0]["became"], "unknown");
}

/// A refusal promises that nothing was sent, whatever its reason.
#[test]
fn an_act_the_helper_refused_leaves_no_step_and_says_why() {
    for (why, code, says) in [
        (Why::Secret, "nothing_changed_yet", "password"),
        (Why::NotOffered, "nothing_changed_yet", "Nothing was done"),
        (Why::Failed, "nothing_changed_yet", "Nothing was done"),
        (Why::Gone, "look_first", "Nothing was done"),
        (Why::Ambiguous, "look_first", "number"),
        (Why::NotRunning, "not_running", "not run"),
        (Why::Never, "never", "never"),
        (Why::PermissionOff, "permission_off", "System Settings"),
    ] {
        let refuses = move |_: &AskOf| Does::Tells(ToldOf::Refused { why });
        let (desk, turn) = desk_with(refuses, Duration::ZERO);
        let told = desk.presses(&turn, "Notes", "Send");
        assert_eq!(told.lines().next(), Some(code), "{why:?}");
        assert!(
            told.contains(says) && !told.contains("atlas-record"),
            "{told}"
        );
        desk.ends(&turn);
        assert_eq!(desk.present()["records"][0]["steps"], json!([]), "{why:?}");
    }
}

#[test]
fn an_act_that_a_stop_elsewhere_kept_back_goes_out_once_more() {
    let asked = AtomicUsize::new(0);
    let act = move |_: &AskOf| {
        Does::Tells(match asked.fetch_add(1, Ordering::SeqCst) {
            0 => ToldOf::Refused { why: Why::Stopped },
            _ => changed(Outcome::Changed),
        })
    };
    let (desk, turn) = desk_with(act, Duration::ZERO);
    assert!(
        desk.presses(&turn, "Notes", "Send")
            .starts_with("changed\n")
    );
    let record = record(&desk, &turn);
    assert_eq!(record["steps"].as_array().map(Vec::len), Some(1));
}

#[test]
fn an_act_waits_while_the_person_uses_the_app_and_then_asks_for_a_new_look() {
    let front = |_: &AskOf| Does::Tells(ToldOf::Refused { why: Why::InFront });
    let (desk, turn) = desk_with(front, Duration::from_secs(20));
    desk.hand.puts_in_front(&notes(), true);
    thread::scope(|scope| {
        let press = scope.spawn(|| desk.presses(&turn, "Notes", "Send"));
        while desk.present()["atWork"][0]["waits"] != "front" {
            thread::sleep(Duration::from_millis(5));
        }
        desk.hand.puts_in_front(&notes(), false);
        assert!(
            press
                .join()
                .expect("it answers")
                .starts_with("look_first\n")
        );
    });
    assert_eq!(desk.present()["atWork"][0]["waits"], "nothing");
    assert_eq!(
        desk.presses(&turn, "Notes", "Send").lines().next(),
        Some("look_first")
    );
    assert_eq!(desk.hand.acts(), 1);
}

#[test]
fn a_turn_that_ends_before_the_person_leaves_the_app_goes_on_when_they_let_it() {
    let act = |what: &AskOf| match what {
        AskOf::Act {
            while_in_front: false,
            ..
        } => Does::Tells(ToldOf::Refused { why: Why::InFront }),
        _ => as_asked(what),
    };
    let (desk, turn) = desk_with(act, Duration::ZERO);
    assert!(
        desk.presses(&turn, "Notes", "Send")
            .starts_with("in_front\n")
    );
    desk.ends(&turn);
    let present = desk.present();
    assert_eq!(present["atWork"][0]["waits"], "front");
    assert_eq!(present["records"][0]["ending"]["kind"], "waits-for-front");

    let goes_on = json!({ "conversation": turn.of.id, "whileInFront": true });
    assert_eq!(
        desk.does("hand_go_on", &goes_on),
        Ok(json!({ "send": true }))
    );
    assert_eq!(desk.present()["atWork"], json!([]));
    let next = desk.turn_by(1, AskedBy::App);
    desk.looks(&next, "Notes");
    assert!(
        desk.presses(&next, "Notes", "Send")
            .starts_with("changed\n")
    );
}

/// The one look after the turn shows the text in a list, beside the field it was written in.
#[test]
fn a_turn_that_wrote_a_text_is_shown_with_the_place_it_stands_in() {
    let looks = Arc::new(AtomicUsize::new(0));
    let hand = PlantedHand::that(move |what| {
        let row = |id, depth, name: &str, value: Option<&str>| PartSeen {
            depth,
            value: value.map(str::to_owned),
            ..part(id, name)
        };
        let field = row(1, 1, "새 항목", Some("우유"));
        let of_now = |parts| hand_rules::seen::LookSeen { parts, ..look(&[]) };
        match what {
            AskOf::Look { .. } if looks.fetch_add(1, Ordering::SeqCst) == 0 => {
                Does::Tells(ToldOf::Look {
                    text: "1 Field \"새 항목\"".into(),
                    look: of_now(vec![row(1, 1, "새 항목", None)]),
                })
            }
            AskOf::Look { .. } => Does::Tells(ToldOf::Look {
                text: String::new(),
                look: of_now(vec![
                    field,
                    row(2, 1, "장보기", None),
                    row(3, 2, "빵", None),
                    row(4, 2, "우유", None),
                    row(5, 1, "완료", None),
                ]),
            }),
            AskOf::Act { .. } => Does::Tells(ToldOf::Act {
                text: "changed".into(),
                seen: ActSeen {
                    outcome: Outcome::Changed,
                    as_asked: AsAsked::So,
                    part: Some(1),
                    new: Vec::new(),
                    after: Some(of_now(vec![field])),
                    still_changing: false,
                    came_forward: false,
                    took_ms: 1,
                },
            }),
            _ => as_asked(what),
        }
    });
    let item = PlantedItem::with([picked(&notes())]);
    let desk = PlantedDesk::tried(&[notes()], item, hand, Duration::ZERO);
    let turn = desk.turn(1);
    desk.looks(&turn, "Notes");
    // No tool writes yet; the desk is asked as one will.
    let cancelled = Cancelled::default();
    let call = Call {
        turn: &turn,
        app: notes(),
        cancelled: &cancelled,
        until: Instant::now(),
    };
    let field = PartRef {
        name: "새 항목".into(),
        role: None,
        id: None,
    };
    let write = HandAct::Write {
        part: field,
        text: "우유".into(),
    };
    desk.desk.acts(&call, &write).expect("it writes");
    let steps = lines(&desk);
    assert_eq!(
        steps[1]["step"]["text"],
        json!(null),
        "it may be a password"
    );
    assert_eq!(steps[2]["step"]["text"], "우유");
    let record = record(&desk, &turn);
    assert_eq!(
        record["ending"],
        json!({ "kind": "shown", "what": "우유", "within": "장보기" })
    );
    assert_eq!(
        record["seen"],
        json!({ "within": "장보기", "rows": [
            { "text": "빵", "isNew": true },
            { "text": "우유", "isNew": true },
        ] })
    );
    let on_disk = fs::read_to_string(desk.records().join("record.jsonl")).expect("a record");
    assert!(!on_disk.contains('빵'), "{on_disk}");
}

#[test]
fn a_field_that_held_something_else_afterwards_is_told_as_nobody_can_tell() {
    let act = |_: &AskOf| {
        let ToldOf::Act { seen, .. } = changed(Outcome::Unknown) else {
            return Does::Dies;
        };
        let as_asked = AsAsked::NotSo { now: "42".into() };
        Does::Tells(ToldOf::Act {
            text: String::new(),
            seen: ActSeen { as_asked, ..seen },
        })
    };
    let (desk, turn) = desk_with(act, Duration::ZERO);
    let told = desk.presses(&turn, "Notes", "Send");
    assert!(told.starts_with("cannot_tell\n"), "{told}");
    assert!(told.contains("> The part now reads \"42\""), "{told}");
    assert_eq!(record(&desk, &turn)["steps"][0]["became"], "unknown");
}

#[test]
fn a_turn_that_only_looked_says_so_and_takes_no_look_after_it() {
    let (desk, turn) = desk_with(as_asked, Duration::ZERO);
    let before = desk.hand.lines().len();
    let record = record(&desk, &turn);
    assert_eq!(record["ending"]["kind"], "only-looked");
    assert_eq!(desk.hand.lines().len(), before);
    assert!(record["readAt"].is_string());
}

#[test]
fn a_new_helper_makes_the_last_look_when_the_first_has_ended() {
    let (desk, turn) = desk_with(as_asked, Duration::ZERO);
    desk.presses(&turn, "Notes", "Send");
    desk.hand.dies();
    let record = record(&desk, &turn);
    assert_eq!(record["ending"]["kind"], "changed");
    assert!(desk.hand.living().is_some());
}
