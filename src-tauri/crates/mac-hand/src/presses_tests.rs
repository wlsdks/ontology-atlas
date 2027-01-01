use std::fs;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, OnceLock};
use std::thread;

use confined_files::fault_points::FaultRun;
use hand_rules::seen::PartSeen;
use serde_json::{Value, json};
use tokio::runtime::Builder;
use turn_door::{AnswersTurn as _, AskedBy, Turn};

use super::*;
use crate::atlas_hand::Hand as _;
use crate::planted::{
    Does, PlantedDesk, PlantedHand, PlantedItem, as_asked, changed, installed, look,
    look as look_of, part, picked, told,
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

/// Until `is_so`, which another thread brings about.
fn waits_until(is_so: impl Fn() -> bool) {
    let until = Instant::now() + Duration::from_secs(20);
    while !is_so() {
        assert!(Instant::now() < until, "it never came");
        thread::sleep(Duration::from_millis(5));
    }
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
    *desk.desk.record() = None;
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
        (Why::OtherWindow, "nothing_changed_yet", "Window menu"),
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

/// What the helper answers after the turn is over belongs to no other turn: the agent hears no word of the
/// app, and the next request has not read it.
#[test]
fn an_answer_that_comes_after_its_turn_changes_nothing_in_the_next_one() {
    let is_held = Arc::new(std::sync::atomic::AtomicBool::new(true));
    let holds = Arc::clone(&is_held);
    let hand = PlantedHand::that(move |what| match what {
        AskOf::Look { .. } if holds.swap(false, Ordering::SeqCst) => Does::Waits,
        _ => as_asked(what),
    });
    let mail = installed("com.apple.mail", "Mail");
    let item = PlantedItem::with([picked(&notes()), picked(&mail)]);
    let desk = PlantedDesk::tried(&[notes(), mail], item, hand, Duration::ZERO);
    let first = desk.turn(1);
    let next = thread::scope(|scope| {
        let look = scope.spawn(|| desk.looks(&first, "Notes"));
        while desk.hand.waits().is_none() {
            thread::sleep(Duration::from_millis(5));
        }
        // As when the turn before has waited long enough for a call that never came back.
        let next = crate::planted::turn(1, AskedBy::Person);
        {
            let mut board = desk.desk.board();
            board.talk(first.of).begin(next);
            board.drop_works(|_| true);
            board.take_hand(&next, &notes(), 0);
        }
        desk.hand.tells(ToldOf::Look {
            text: "1 Button \"Send\"".into(),
            look: look_of(&["Send"]),
        });
        let told = look.join().expect("it answers");
        assert!(told.starts_with("no_turn\n"), "{told}");
        assert!(!told.contains("Send"), "{told}");
        next
    });
    let mut board = desk.desk.board();
    let work = board.works.of(next.of, &notes().copy.id);
    let work = work.expect("the next turn has it");
    assert!(work.is_busy, "it is let go of by the next turn alone");
    let run = work.run.as_ref().expect("a run");
    assert!(!run.has_looked(desk.hand.living().expect("it lives")));
    let mail = installed("com.apple.mail", "Mail").copy.id;
    assert_eq!(board.talk(next.of).also_read(&mail), None);
}

/// Atlas may run for months, so the start alone does not keep the record short.
#[test]
fn a_record_that_grows_too_long_is_cut_as_a_turn_ends_and_the_page_forgets_what_went() {
    let (desk, turn) = desk_with(as_asked, Duration::ZERO);
    let _on_no_disk = FaultRun::unharmed(&desk.records());
    let first = began(
        desk.desk
            .board()
            .works
            .of(turn.of, &notes().copy.id)
            .expect("at work"),
    );
    let grows = |runs: usize| {
        let mut record = desk.desk.record();
        let file = record.as_mut().expect("it is open");
        let ids = (0..runs).map(|_| uuid::Uuid::new_v4());
        ids.map(|id| file.began(id, &first).map(|()| id).expect("writes"))
            .collect::<Vec<_>>()
    };
    let old = grows(1);
    desk.presses(&turn, "Notes", "Send");
    desk.ends(&turn);
    grows(6_000);
    let size = || {
        fs::metadata(desk.records().join("record.jsonl"))
            .expect("a file")
            .len()
    };
    assert!(size() > 1024 * 1024);
    let next = desk.turn(1);
    desk.looks(&next, "Notes");
    desk.presses(&next, "Notes", "Send");
    desk.ends(&next);
    assert!(size() < 1024 * 1024);
    let text = fs::read_to_string(desk.records().join("record.jsonl")).expect("a record");
    assert!(!text.contains(&old[0].to_string()));
    // Of the two the page knew, the older one went with its lines.
    let present = desk.present();
    assert_eq!(present["records"].as_array().map(Vec::len), Some(1));
    let left = present["records"][0]["id"]
        .as_str()
        .expect("an id")
        .to_owned();
    assert!(text.contains(&left));
}

/// The act of a turn that is over stands in no run of the next one.
#[test]
fn what_became_of_an_act_is_written_down_for_its_own_turn_alone() {
    let (desk, first) = desk_with(|_| Does::Waits, Duration::ZERO);
    let next = thread::scope(|scope| {
        let press = scope.spawn(|| desk.presses(&first, "Notes", "Send"));
        while desk.hand.waits().is_none() {
            thread::sleep(Duration::from_millis(5));
        }
        let next = crate::planted::turn(1, AskedBy::Person);
        {
            let mut board = desk.desk.board();
            board.talk(first.of).begin(next);
            board.drop_works(|_| true);
            board.take_hand(&next, &notes(), 0);
            let work = board.works.of_mut(next.of, &notes().copy.id);
            let run = work.and_then(|work| work.run.as_mut()).expect("a run");
            run.sent(run.next_opening("Notes"));
        }
        desk.hand.tells(changed(Outcome::Changed));
        let told = press.join().expect("it answers");
        assert!(told.starts_with("cannot_tell\n"), "{told}");
        next
    });
    let board = desk.desk.board();
    let work = board.works.of(next.of, &notes().copy.id);
    let run = work.and_then(|work| work.run.as_ref()).expect("a run");
    assert_eq!(run.steps[0].became, hand_rules::ending::Became::Sent);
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
    let words = json!({ "app": "Notes", "part": "새 항목", "text": "우유" });
    let wrote = told(&desk.desk, &turn, "write", words);
    assert!(wrote.starts_with("changed\n"), "{wrote}");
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

/// Each of them is an act in every rule. The first look is of Notes, which was read when Mail is acted in.
#[test]
fn whatever_acts_is_held_to_the_same_order() {
    use hand_rules::acts::HandTool;
    use turn_door::Reach;

    let mail = installed("com.apple.mail", "Mail");
    let apps = [notes(), mail];
    for tool in HandTool::ALL.into_iter().filter(|tool| tool.acts()) {
        let item = PlantedItem::with(apps.iter().map(picked));
        let hand = PlantedHand::that(as_asked);
        let desk = PlantedDesk::tried(&apps, item, hand, Duration::ZERO);
        let turn = desk.turn(1);
        let does = |turn: &Turn, app: &str| {
            let given = json!({
                "app": app, "part": "Send", "text": "a", "to": "on", "path": ["File"], "key": "up",
            });
            told(&desk.desk, turn, tool.name(), given)
        };
        let is = |told: &str, code: &str| assert_eq!(told.lines().next(), Some(code), "{tool:?}");
        is(&does(&turn, "Notes"), "look_first");
        desk.looks(&turn, "Notes");
        let reads = Turn {
            may: Reach::Look,
            ..turn
        };
        is(&does(&reads, "Notes"), "only_looks");
        desk.looks(&turn, "Mail");
        is(&does(&turn, "Mail"), "waiting_for_person");
        assert_eq!(desk.hand.acts(), 0, "{tool:?}");
        desk.answers("this-request").expect("it is allowed");
        is(&does(&turn, "Mail"), "changed");
        assert_eq!(lines(&desk)[1]["step"]["act"], tool.name());
        desk.stops(&turn);
        is(&does(&turn, "Mail"), "stopped_by_person");
        assert_eq!(desk.hand.acts(), 1, "{tool:?}");
    }
}

#[test]
fn a_text_the_helper_did_not_write_stands_in_no_record() {
    let refuses = |_: &AskOf| Does::Tells(ToldOf::Refused { why: Why::Secret });
    let (desk, turn) = desk_with(refuses, Duration::ZERO);
    let words = json!({ "app": "Notes", "part": "암호", "text": "열려라" });
    let wrote = told(&desk.desk, &turn, "write", words);
    assert!(wrote.contains("password"), "{wrote}");
    record(&desk, &turn);
    let on_disk = fs::read_to_string(desk.records().join("record.jsonl")).expect("a record");
    assert!(!on_disk.contains("열려라"), "{on_disk}");
}

/// As by Escape in the terminal, or with the terminal itself. The act of another conversation goes on.
#[test]
fn the_end_of_a_turn_calls_back_its_own_act_and_no_other() {
    let mail = installed("com.apple.mail", "Mail");
    let apps = [notes(), mail];
    let hand = PlantedHand::that(|what| match what {
        AskOf::Act { .. } => Does::Waits,
        _ => as_asked(what),
    });
    let item = PlantedItem::with(apps.iter().map(picked));
    let desk = PlantedDesk::tried(&apps, item, hand, Duration::ZERO);
    let (ending, other) = (desk.turn(1), desk.turn(2));
    desk.looks(&ending, "Notes");
    desk.looks(&other, "Mail");
    let goes_out = |acts: usize| {
        waits_until(|| desk.hand.acts() == acts && desk.hand.waits().is_some());
        desk.hand.waits().expect("it waits")
    };
    let called_back = || {
        let lines = desk.hand.lines().into_iter();
        let acts = lines.filter_map(|line| match line {
            AskOf::CallBack { act } => Some(act),
            _ => None,
        });
        acts.collect::<Vec<_>>()
    };
    thread::scope(|scope| {
        let held = scope.spawn(|| desk.presses(&ending, "Notes", "Send"));
        let act = goes_out(1);
        let goes_on = scope.spawn(|| desk.presses(&other, "Mail", "Send"));
        waits_until(|| desk.hand.waits() > Some(act));
        let ends = scope.spawn(|| desk.ends(&ending));
        waits_until(|| !called_back().is_empty());
        assert_eq!(called_back(), [act]);
        desk.hand.tells(changed(Outcome::Changed));
        let told = goes_on.join().expect("it answers");
        assert!(told.starts_with("changed\n"), "{told}");
        desk.hand.tells(ToldOf::Refused { why: Why::Stopped });
        let told = held.join().expect("it answers");
        assert!(told.starts_with("no_turn\n"), "{told}");
        ends.join().expect("it ends");
    });
    assert_eq!(desk.hand.acts(), 2, "it did not go out once more");
    assert_eq!(desk.present()["records"][0]["steps"], json!([]));
}

/// A desk whose end of a turn is written down once the test lets it, as after a slow last look.
fn with_ends_held(
    act: impl Fn(&AskOf) -> Does + Send + Sync + 'static,
    then: impl FnOnce(&PlantedDesk, &dyn Fn()),
) {
    let threads = Builder::new_multi_thread().max_blocking_threads(1).build();
    let threads = threads.expect("a runtime");
    let (lets_go, held) = std::sync::mpsc::channel::<()>();
    threads.spawn_blocking(move || held.recv());
    let hand = PlantedHand::that(move |what| match what {
        AskOf::Act { .. } => act(what),
        _ => as_asked(what),
    });
    let item = PlantedItem::default();
    let later = threads.handle();
    let desk = PlantedDesk::tried_beside(later, &[notes()], item, hand, Duration::ZERO);
    desk.desk.read_what_is_kept();
    then(&desk, &|| {
        lets_go.send(()).expect("it is held");
        waits_until(|| desk.present()["records"][0].is_object());
    });
}

#[test]
fn a_turn_that_waited_waits_for_nobody_once_the_next_one_has_begun() {
    let in_front = |_: &AskOf| Does::Tells(ToldOf::Refused { why: Why::InFront });
    with_ends_held(in_front, |desk, ends_are_written| {
        let turn = desk.turn(1);
        desk.looks(&turn, "Notes");
        desk.answers("this-conversation").expect("it is allowed");
        desk.looks(&turn, "Notes");
        assert!(desk.presses(&turn, "Notes", "Send").starts_with("in_front"));
        desk.ends(&turn);
        assert_eq!(desk.present()["atWork"][0]["waits"], "front");
        let next = desk.turn_by(1, AskedBy::App);
        desk.ends(&next);
        ends_are_written();
        assert_eq!(desk.present()["atWork"], json!([]));
    });
}

/// The terminal is closed as the turn ends, and what was allowed goes with it.
#[test]
fn the_last_look_of_a_turn_is_taken_though_its_agent_has_ended() {
    with_ends_held(as_asked, |desk, ends_are_written| {
        let turn = desk.turn(1);
        desk.looks(&turn, "Notes");
        desk.answers("this-conversation").expect("it is allowed");
        desk.looks(&turn, "Notes");
        desk.presses(&turn, "Notes", "Send");
        let looks = || {
            let lines = desk.hand.lines().into_iter();
            lines
                .filter(|line| matches!(line, AskOf::Look { .. }))
                .count()
        };
        let before = looks();
        desk.ends(&turn);
        desk.desk.run_ended(&turn.of);
        ends_are_written();
        assert_eq!(looks(), before + 1);
    });
}

/// One that reads as a secret by itself, and one that only its field's name gives away.
#[test]
fn a_secret_is_typed_whole_and_stands_masked_in_all_that_is_kept_and_shown() {
    for (field, secret) in [
        ("Note", "sk-madeup0123456789abcdef"),
        ("API token", "swordfish"),
    ] {
        let given = Arc::new(OnceLock::new());
        let typed = Arc::clone(&given);
        let hand = PlantedHand::that(move |what| match what {
            AskOf::Act { act, .. } => {
                let HandAct::Write { text, .. } = act else {
                    unreachable!("it is asked to write");
                };
                typed.set(text.clone()).expect("one act");
                let ToldOf::Act { text, mut seen } = changed(Outcome::Changed) else {
                    unreachable!("an act is told as one");
                };
                seen.new = vec![part(2, secret)];
                Does::Tells(ToldOf::Act { text, seen })
            }
            AskOf::Look { .. } if typed.get().is_some() => Does::Tells(ToldOf::Look {
                text: String::new(),
                look: look_of(&[field, secret, "Saved"]),
            }),
            _ => as_asked(what),
        });
        let item = PlantedItem::with([picked(&notes())]);
        let desk = PlantedDesk::tried(&[notes()], item, hand, Duration::ZERO);
        let turn = desk.turn(1);
        desk.looks(&turn, "Notes");
        let writes = json!({ "app": "Notes", "part": field, "text": secret });
        told(&desk.desk, &turn, "write", writes);
        assert_eq!(given.get().map(String::as_str), Some(secret));
        let control = format!("{:?}", *desk.desk.controls().borrow());
        assert!(control.contains("••••"), "{control}");
        let at_work = desk.present()["atWork"].to_string();
        let record = record(&desk, &turn);
        assert_eq!(record["steps"][0]["text"], "••••");
        assert_eq!(record["ending"]["kind"], "shown");
        assert_eq!(record["ending"]["what"], "••••");
        let kept = fs::read_to_string(desk.records().join("record.jsonl")).expect("a record");
        for said in [control, at_work, record.to_string(), kept] {
            assert!(!said.contains(secret), "{said}");
        }
    }
}

/// The helper dies over the write, and the next turn presses the row that reads as what was written.
#[test]
fn a_written_secret_is_known_in_every_turn_also_where_nobody_heard_what_became_of_it() {
    let shows = || {
        let mut look = look_of(&["Password", "Saved", "swordfish"]);
        look.parts[0].value = Some("swordfish".to_owned());
        look
    };
    let hand = PlantedHand::that(move |what| match what {
        AskOf::Act {
            act: HandAct::Write { .. },
            ..
        } => Does::Dies,
        AskOf::Act { .. } => Does::Tells(changed(Outcome::Changed)),
        AskOf::Look { .. } => Does::Tells(ToldOf::Look {
            text: String::new(),
            look: shows(),
        }),
        _ => as_asked(what),
    });
    let item = PlantedItem::with([picked(&notes())]);
    let desk = PlantedDesk::tried(&[notes()], item, hand, Duration::ZERO);
    let turn = desk.turn(1);
    desk.looks(&turn, "Notes");
    let writes = json!({ "app": "Notes", "part": "Password", "text": "swordfish" });
    told(&desk.desk, &turn, "write", writes);
    desk.looks(&turn, "Notes");
    desk.presses(&turn, "Notes", "Saved");
    let first = record(&desk, &turn).to_string();
    let turn = desk.turn(1);
    desk.looks(&turn, "Notes");
    desk.presses(&turn, "Notes", "swordfish");
    let control = format!("{:?}", *desk.desk.controls().borrow());
    record(&desk, &turn);
    let kept = fs::read_to_string(desk.records().join("record.jsonl")).expect("a record");
    assert!(kept.contains("••••"), "{kept}");
    for said in [first, control, desk.present().to_string(), kept] {
        assert!(!said.contains("swordfish"), "{said}");
    }
}
