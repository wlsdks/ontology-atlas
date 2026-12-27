use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;

use hand_rules::shut::Declares;
use hand_rules::wire::{AskOf, Permission, ToldOf, Why};
use serde_json::{Value, json};
use tokio::runtime::Builder;
use turn_door::{AskedBy, NO_TURN, Reach};

use super::*;
use crate::planted::{
    Does, PlantedDesk, PlantedHand, PlantedItem, as_asked, installed, locked, picked,
};

const LONG: Duration = Duration::from_secs(20);

fn code(answer: &str) -> &str {
    answer.lines().next().unwrap_or_default()
}

fn notes() -> InstalledApp {
    installed("com.apple.notes", "Notes")
}

fn mail() -> InstalledApp {
    installed("com.apple.mail", "Mail")
}

/// Notes is picked, and Mail is not.
fn with_notes(hand: PlantedHand, hold: Duration) -> PlantedDesk {
    let item = PlantedItem::with([picked(&notes())]);
    PlantedDesk::tried(&[notes(), mail()], item, hand, hold)
}

fn desk() -> PlantedDesk {
    with_notes(PlantedHand::that(as_asked), Duration::ZERO)
}

/// Until `is_so`, which another thread brings about.
fn waits_until(is_so: impl Fn() -> bool) {
    let until = Instant::now() + LONG;
    while !is_so() {
        assert!(Instant::now() < until, "it never came");
        thread::sleep(Duration::from_millis(5));
    }
}

#[test]
fn a_desk_that_is_not_offered_lends_no_tool_and_lets_no_call_through() {
    let desk = Desk::default();
    assert!(desk.tools().is_empty());
    let turn = crate::planted::turn(1, AskedBy::Person);
    desk.turn_begins(&turn);
    let call = ToolCall {
        name: "press".into(),
        arguments: json!({ "app": "미리 알림", "part": "등록" }),
    };
    let answer = desk.call(&turn, call, &Cancelled::default());
    assert!(answer.is_error);
    assert_eq!(code(&answer.text), "not_picked");
}

#[test]
fn the_door_and_the_desk_have_one_word_for_a_call_outside_a_turn() {
    assert_eq!(NO_TURN, Code::NoTurn.as_str());
    let desk = desk();
    let turn = desk.turn(1);
    desk.ends(&turn);
    assert_eq!(code(&desk.looks(&turn, "Notes")), "no_turn");
    assert!(desk.hand.lines().is_empty());
}

#[test]
fn an_agent_looks_presses_and_is_told_the_record_after_its_first_act() {
    let desk = desk();
    let names: Vec<_> = desk.desk.tools().iter().map(|tool| tool.name).collect();
    assert_eq!(names, ["look", "press", "write", "set", "menu", "key"]);
    let turn = desk.turn(1);
    let looked = desk.looks(&turn, "Notes");
    assert_eq!(code(&looked), "looked");
    assert!(looked.ends_with("From the app \"Notes\":\n> 1 Button \"Send\""));
    let pressed = desk.presses(&turn, "com.apple.Notes", "Send");
    assert_eq!(code(&pressed), "changed");
    assert_eq!(desk.present()["records"], json!([]));
    desk.ends(&turn);
    let record = desk.present()["records"][0]["id"].clone();
    let last = format!("atlas-record: {}", record.as_str().expect("an id"));
    assert_eq!(pressed.lines().last(), Some(last.as_str()));
}

#[test]
fn an_app_that_stays_shut_is_shut_also_when_it_stands_among_the_picks() {
    let says = |declares| InstalledApp {
        declares,
        ..installed("org.example.app", "Example")
    };
    let none = Declares::default();
    let shut = [
        installed("com.apple.Terminal", "Terminal"),
        installed("com.microsoft.VSCode", "Code"),
        installed("com.apple.passwords", "Passwords"),
        installed("com.apple.systempreferences", "Settings"),
        installed("com.openai.chat", "Chat"),
        installed("com.apple.finder", "Finder"),
        installed("com.apple.safari", "Safari"),
        installed("dev.jinan.ontology-atlas", "Atlas"),
        says(Declares {
            opens_web_pages: true,
            ..none
        }),
        says(Declares {
            opens_scripts: true,
            ..none
        }),
        says(Declares {
            is_developer_tool: true,
            ..none
        }),
    ];
    for app in shut {
        let hand = PlantedHand::that(as_asked);
        let item = PlantedItem::with([picked(&app)]);
        let desk = PlantedDesk::tried(std::slice::from_ref(&app), item, hand, Duration::ZERO);
        let turn = desk.turn(1);
        assert_eq!(code(&desk.looks(&turn, &app.name)), "never", "{}", app.name);
        assert_eq!(code(&desk.presses(&turn, &app.name, "OK")), "never");
        assert!(desk.hand.lines().is_empty());
        assert_eq!(desk.present()["asks"], json!([]));
        let refused = desk.does("hand_pick", &json!({ "id": app.copy.id.as_str() }));
        assert_eq!(refused, Err("hand-app-shut".into()));
    }
}

#[test]
fn an_app_nobody_picked_asks_the_person_once_and_sends_no_line() {
    let desk = desk();
    let turn = desk.turn(1);
    assert_eq!(code(&desk.looks(&turn, "Mail")), "waiting_for_person");
    assert_eq!(
        code(&desk.presses(&turn, "Mail", "Send")),
        "waiting_for_person"
    );
    assert!(desk.hand.lines().is_empty());
    let present = desk.present();
    assert_eq!(present["asks"].as_array().map(Vec::len), Some(1));
    assert_eq!(present["asks"][0]["app"]["name"], "Mail");
    assert_eq!(present["asks"][0]["alsoRead"], json!(null));
    assert_eq!(present["atWork"][0]["waits"], "person");

    // The question outlives the turn, and a call after a line of Atlas joins it.
    desk.ends(&turn);
    assert_eq!(desk.present()["atWork"][0]["isTurnOpen"], false);
    let next = desk.turn_by(1, AskedBy::App);
    assert_eq!(code(&desk.looks(&next, "Mail")), "waiting_for_person");
    assert_eq!(desk.present()["asks"], present["asks"]);
    assert_eq!(desk.present()["atWork"].as_array().map(Vec::len), Some(1));
    assert!(
        desk.present()["records"]
            .as_array()
            .is_some_and(Vec::is_empty)
    );
}

/// They wrote something else, and an answer from now on would be to a request that is over.
#[test]
fn what_the_person_writes_next_closes_the_questions_they_passed_over() {
    let desk = desk();
    let (turn, other) = (desk.turn(1), desk.turn(2));
    desk.looks(&turn, "Mail");
    desk.looks(&other, "Mail");
    desk.ends(&turn);
    let passed_over = desk.present()["asks"][0]["id"].clone();
    desk.turn(1);
    let present = desk.present();
    let asks = present["asks"].as_array().expect("a list");
    assert_eq!(asks.len(), 1, "the other conversation's stands");
    assert_ne!(asks[0]["id"], passed_over);
    assert_eq!(present["atWork"].as_array().map(Vec::len), Some(1));
    let late = json!({ "ask": passed_over, "answer": "always" });
    let refused = desk.does("hand_ask_answer", &late);
    assert_eq!(refused, Err("hand-ask-not-waiting".into()));
}

#[test]
fn an_unknown_app_and_two_copies_of_one_are_told_apart() {
    let mut copy = notes();
    copy.copy.path = "/Users/a/Notes.app".into();
    let item = PlantedItem::with([picked(&notes())]);
    let hand = PlantedHand::that(as_asked);
    let desk = PlantedDesk::tried(&[notes(), copy], item, hand, Duration::ZERO);
    let turn = desk.turn(1);
    for called in ["Notes", "com.apple.notes"] {
        assert_eq!(code(&desk.looks(&turn, called)), "several_copies");
    }
    assert_eq!(code(&desk.looks(&turn, "Nothing")), "not_picked");
    let refused = desk.does("hand_pick", &json!({ "id": "com.apple.notes" }));
    assert_eq!(refused, Err("hand-several-copies".into()));
    assert!(desk.hand.lines().is_empty());
}

#[test]
fn a_picked_copy_that_moved_is_not_picked() {
    let desk = desk();
    locked(&desk.mac.apps)[0].copy.path = "/Users/a/Notes.app".into();
    let turn = desk.turn(1);
    assert_eq!(code(&desk.looks(&turn, "Notes")), "waiting_for_person");
    assert_eq!(desk.present()["picks"], json!([]));
}

#[test]
fn a_refusal_stands_until_the_person_writes_again() {
    let desk = desk();
    let turn = desk.turn(1);
    desk.looks(&turn, "Mail");
    assert_eq!(desk.answers("refuse"), Ok(json!({ "send": false })));
    // Nobody is said to work in an app that was just refused.
    assert_eq!(desk.present()["atWork"], json!([]));
    assert_eq!(code(&desk.looks(&turn, "Mail")), "not_picked");
    desk.ends(&turn);
    let by_atlas = desk.turn_by(1, AskedBy::App);
    assert_eq!(code(&desk.looks(&by_atlas, "Mail")), "not_picked");
    assert_eq!(desk.present()["asks"], json!([]));
    desk.ends(&by_atlas);
    let by_person = desk.turn(1);
    assert_eq!(code(&desk.looks(&by_person, "Mail")), "waiting_for_person");
    assert!(desk.hand.lines().is_empty());
}

#[test]
fn an_answer_for_one_conversation_is_gone_with_it() {
    let desk = desk();
    let turn = desk.turn(1);
    desk.looks(&turn, "Mail");
    assert_eq!(
        desk.answers("this-conversation"),
        Ok(json!({ "send": false }))
    );
    assert_eq!(code(&desk.looks(&turn, "Mail")), "looked");
    desk.ends(&turn);
    assert_eq!(code(&desk.looks(&desk.turn(1), "Mail")), "looked");
    assert_eq!(
        code(&desk.looks(&desk.turn(2), "Mail")),
        "waiting_for_person"
    );
    assert_eq!(desk.present()["picks"].as_array().map(Vec::len), Some(1));
}

/// The chat is open again later, as after another model was chosen or Atlas ended an agent at rest.
#[test]
fn what_was_allowed_for_a_conversation_goes_with_the_agent_that_ran() {
    let desk = desk();
    let turn = desk.turn(1);
    desk.looks(&turn, "Mail");
    desk.answers("this-conversation").expect("it is allowed");
    desk.looks(&turn, "Mail");
    assert_eq!(code(&desk.presses(&turn, "Mail", "Send")), "changed");
    desk.ends(&turn);
    let looks = desk.hand.lines().len();
    desk.desk.run_ended(&turn.of);
    let next = desk.turn(1);
    assert_eq!(code(&desk.looks(&next, "Mail")), "waiting_for_person");
    assert_eq!(desk.hand.lines().len(), looks, "nothing of it is read");
    // Answered while no agent runs, it is for the one that goes on.
    desk.ends(&next);
    desk.desk.run_ended(&turn.of);
    assert_eq!(
        desk.answers("this-conversation"),
        Ok(json!({ "send": true }))
    );
    let goes_on = desk.turn_by(1, AskedBy::App);
    assert_eq!(code(&desk.looks(&goes_on, "Mail")), "looked");
}

#[test]
fn a_call_goes_on_by_itself_once_the_person_picks_the_app_for_always() {
    let desk = with_notes(PlantedHand::that(as_asked), LONG);
    let turn = desk.turn(1);
    thread::scope(|scope| {
        let looked = scope.spawn(|| desk.looks(&turn, "Mail"));
        waits_until(|| desk.present()["asks"][0]["id"].is_string());
        assert_eq!(desk.answers("always"), Ok(json!({ "send": false })));
        assert_eq!(code(&looked.join().expect("it answers")), "looked");
    });
    desk.ends(&turn);
    assert_eq!(code(&desk.looks(&desk.turn(2), "Mail")), "looked");
    assert_eq!(desk.present()["picks"][1]["permission"], "allowed");
}

#[test]
fn an_answer_after_the_turn_says_that_the_agent_is_to_be_told() {
    let desk = desk();
    let turn = desk.turn(1);
    desk.looks(&turn, "Mail");
    desk.ends(&turn);
    assert_eq!(desk.answers("always"), Ok(json!({ "send": true })));
    assert_eq!(desk.present()["atWork"], json!([]));
    let goes_on = desk.turn_by(1, AskedBy::App);
    assert_eq!(code(&desk.looks(&goes_on, "Mail")), "looked");
}

#[test]
fn a_pick_the_keychain_did_not_take_is_none_and_the_question_stays() {
    let desk = desk();
    let turn = desk.turn(1);
    desk.looks(&turn, "Mail");
    desk.item.takes_nothing.store(true, Ordering::SeqCst);
    let refused = desk.answers("always").expect_err("it is not kept");
    assert!(refused.contains("hand-picks-not-kept"), "{refused}");
    assert_eq!(desk.present()["asks"].as_array().map(Vec::len), Some(1));
    assert_eq!(code(&desk.looks(&turn, "Mail")), "waiting_for_person");
}

/// As where the person has not unlocked it yet, or said no to macOS the first time.
#[test]
fn picks_that_did_not_read_are_read_by_the_next_who_asks() {
    let desk = desk();
    desk.item.fails.store(1, Ordering::SeqCst);
    let turn = desk.turn(1);
    assert_eq!(code(&desk.looks(&turn, "Notes")), "waiting_for_person");
    assert!(desk.present()["trouble"].is_string());
    // The person may just have said no to macOS, so the same request does not ask them again.
    assert_eq!(code(&desk.looks(&turn, "Notes")), "waiting_for_person");
    let turn = desk.turn(1);
    assert_eq!(code(&desk.looks(&turn, "Notes")), "looked");
    let present = desk.present();
    assert_eq!(present["trouble"], json!(null));
    assert_eq!(present["picks"].as_array().map(Vec::len), Some(1));
    assert_eq!(present["asks"], json!([]));
}

#[test]
fn a_call_that_waits_for_the_keychain_answers_in_its_time_and_hears_a_stop() {
    let runtime = Builder::new_multi_thread().build().expect("a runtime");
    let with = |hold: Duration| {
        let item = PlantedItem::with([picked(&notes())]);
        let hand = PlantedHand::that(as_asked);
        PlantedDesk::tried_beside(runtime.handle(), &[notes()], item, hand, hold)
    };
    let desk = with(Duration::from_millis(50));
    let turn = desk.turn(1);
    let asks = locked(&desk.item.asks);
    for _ in 0..2 {
        let told = desk.looks(&turn, "Notes");
        assert!(told.starts_with("waiting_for_person\nmacOS asks"), "{told}");
    }
    drop(asks);
    waits_until(|| desk.desk.board().reading.is_done);
    assert_eq!(code(&desk.looks(&turn, "Notes")), "looked");

    let desk = with(LONG);
    let turn = desk.turn(1);
    let asks = locked(&desk.item.asks);
    thread::scope(|scope| {
        let looks = scope.spawn(|| desk.looks(&turn, "Notes"));
        waits_until(|| desk.desk.board().reading.is_under_way);
        desk.stops(&turn);
        let told = looks.join().expect("it answers");
        assert_eq!(code(&told), "stopped_by_person");
    });
    drop(asks);
}

#[test]
fn a_list_of_a_newer_atlas_picks_nothing_and_the_page_says_so() {
    let desk = desk();
    let newer = r#"{"v":2,"picks":[]}"#.to_owned();
    *locked(&desk.item.text) = Some(newer.clone());
    let turn = desk.turn(1);
    assert_eq!(code(&desk.looks(&turn, "Notes")), "waiting_for_person");
    assert_eq!(desk.present()["trouble"], "picks-of-a-newer-atlas");
    assert!(desk.answers("always").is_err());
    assert_eq!(*locked(&desk.item.text), Some(newer));
}

#[test]
fn an_act_without_a_look_of_this_turn_by_this_helper_does_not_go_out() {
    let desk = desk();
    let first = desk.turn(1);
    assert_eq!(code(&desk.presses(&first, "Notes", "Send")), "look_first");
    desk.looks(&first, "Notes");
    desk.ends(&first);
    let second = desk.turn(1);
    assert_eq!(code(&desk.presses(&second, "Notes", "Send")), "look_first");
    desk.looks(&second, "Notes");
    desk.hand.dies();
    assert_eq!(code(&desk.presses(&second, "Notes", "Send")), "look_first");
    assert_eq!(code(&desk.presses(&second, "Notes", " ")), "look_first");
    assert_eq!(desk.hand.acts(), 0);
}

#[test]
fn a_turn_that_only_reads_looks_and_presses_nothing() {
    let desk = desk();
    let turn = Turn {
        may: Reach::Look,
        ..desk.turn(1)
    };
    desk.desk.turn_begins(&turn);
    assert_eq!(code(&desk.looks(&turn, "Notes")), "looked");
    assert_eq!(code(&desk.presses(&turn, "Notes", "Send")), "only_looks");
    assert_eq!(desk.hand.acts(), 0);
}

#[test]
fn another_conversation_waits_until_the_turn_has_let_go_of_the_app() {
    let desk = desk();
    let (first, second) = (desk.turn(1), desk.turn(2));
    desk.looks(&first, "Notes");
    assert_eq!(code(&desk.looks(&second, "Notes")), "in_use");
    desk.ends(&first);
    assert_eq!(code(&desk.looks(&second, "Notes")), "looked");
}

#[test]
fn a_request_that_read_one_app_is_asked_about_before_it_acts_in_another() {
    let desk = desk();
    let turn = desk.turn(1);
    desk.does("hand_pick", &json!({ "id": "com.apple.mail" }))
        .expect("it is picked");
    desk.looks(&turn, "Notes");
    assert_eq!(code(&desk.looks(&turn, "Mail")), "looked");
    assert_eq!(
        code(&desk.presses(&turn, "Mail", "Send")),
        "waiting_for_person"
    );
    assert_eq!(desk.present()["asks"][0]["alsoRead"]["name"], "Notes");
    for answer in ["always", "this-conversation"] {
        assert_eq!(desk.answers(answer), Err("hand-answer-not-fitting".into()));
    }
    assert_eq!(desk.answers("this-request"), Ok(json!({ "send": false })));
    assert_eq!(code(&desk.presses(&turn, "Mail", "Send")), "changed");

    // It holds for this request alone, and a no to it leaves the look free.
    desk.ends(&turn);
    let next = desk.turn(1);
    desk.looks(&next, "Notes");
    desk.looks(&next, "Mail");
    assert_eq!(
        code(&desk.presses(&next, "Mail", "Send")),
        "waiting_for_person"
    );
    desk.answers("refuse").expect("it is refused");
    assert_eq!(code(&desk.presses(&next, "Mail", "Send")), "only_looks");
    assert_eq!(code(&desk.looks(&next, "Mail")), "looked");
    assert_eq!(desk.hand.acts(), 1);
}

/// The yes was for what could be carried over when it was given.
#[test]
fn an_app_read_after_the_yes_is_asked_about_anew_in_the_same_request() {
    let chat = installed("com.example.chat", "Chat");
    let apps = [notes(), mail(), chat];
    let item = PlantedItem::with(apps.iter().map(picked));
    let hand = PlantedHand::that(as_asked);
    let desk = PlantedDesk::tried(&apps, item, hand, Duration::ZERO);
    let turn = desk.turn(1);
    desk.looks(&turn, "Notes");
    desk.looks(&turn, "Mail");
    desk.presses(&turn, "Mail", "Send");
    // Read while the question about Notes stands, which the answer to it does not cover.
    desk.looks(&turn, "Chat");
    desk.answers("this-request").expect("it is allowed");
    assert_eq!(
        code(&desk.presses(&turn, "Mail", "Send")),
        "waiting_for_person"
    );
    assert_eq!(desk.present()["asks"][0]["alsoRead"]["name"], "Chat");
    assert_eq!(desk.hand.acts(), 0);
    desk.answers("this-request").expect("it is allowed");
    assert_eq!(code(&desk.presses(&turn, "Mail", "Send")), "changed");
    // Nothing new has been read since.
    desk.looks(&turn, "Notes");
    assert_eq!(code(&desk.presses(&turn, "Mail", "Send")), "changed");
}

#[test]
fn a_question_about_one_request_goes_with_it_and_one_about_an_app_once_it_is_picked() {
    let desk = desk();
    let turn = desk.turn(1);
    desk.looks(&turn, "Mail");
    desk.does("hand_pick", &json!({ "id": "com.apple.mail" }))
        .expect("it is picked");
    assert_eq!(code(&desk.looks(&turn, "Mail")), "looked");
    assert_eq!(desk.present()["asks"], json!([]));

    desk.looks(&turn, "Notes");
    desk.looks(&turn, "Mail");
    desk.presses(&turn, "Mail", "Send");
    desk.ends(&turn);
    assert!(desk.present()["asks"][0]["alsoRead"].is_object());
    let by_atlas = desk.turn_by(1, AskedBy::App);
    desk.ends(&by_atlas);
    assert_eq!(desk.present()["asks"].as_array().map(Vec::len), Some(1));
    desk.turn(1);
    assert_eq!(desk.present()["asks"], json!([]));
    assert_eq!(desk.present()["atWork"], json!([]));
}

#[test]
fn an_ordinary_question_takes_no_answer_for_one_request() {
    let desk = desk();
    desk.looks(&desk.turn(1), "Mail");
    let refused = desk.answers("this-request");
    assert_eq!(refused, Err("hand-answer-not-fitting".into()));
}

#[test]
fn an_app_taken_off_the_list_is_asked_for_anew_in_the_middle_of_a_turn() {
    let desk = desk();
    let turn = desk.turn(1);
    desk.looks(&turn, "Notes");
    desk.does("hand_unpick", &json!({ "id": "com.apple.notes" }))
        .expect("it is taken off");
    assert_eq!(
        code(&desk.presses(&turn, "Notes", "Send")),
        "waiting_for_person"
    );
    let lines = desk.hand.lines().len();
    desk.ends(&turn);
    assert_eq!(desk.hand.lines().len(), lines, "not even a last look");
}

#[test]
fn a_call_waits_for_the_switch_of_macos_and_asks_until_it_is_on() {
    let asked = std::sync::atomic::AtomicUsize::new(0);
    let hand = PlantedHand::that(move |what| match what {
        AskOf::Permission { .. } if asked.fetch_add(1, Ordering::SeqCst) == 0 => {
            Does::Tells(ToldOf::Permission {
                is: Permission::Off,
            })
        }
        _ => as_asked(what),
    });
    let desk = with_notes(hand, LONG);
    assert_eq!(code(&desk.looks(&desk.turn(1), "Notes")), "looked");
}

#[test]
fn a_switch_that_stays_off_is_what_the_turn_came_to() {
    let hand = PlantedHand::that(|what| match what {
        AskOf::Permission { .. } => Does::Tells(ToldOf::Permission {
            is: Permission::Off,
        }),
        _ => as_asked(what),
    });
    let desk = with_notes(hand, Duration::ZERO);
    let turn = desk.turn(1);
    assert_eq!(code(&desk.looks(&turn, "Notes")), "permission_off");
    assert_eq!(desk.present()["picks"][0]["permission"], "off");
    desk.ends(&turn);
    let present = desk.present();
    assert_eq!(present["records"][0]["ending"]["kind"], "permission-off");
    assert_eq!(present["atWork"][0]["waits"], "permission");
    assert!(
        !desk
            .hand
            .lines()
            .iter()
            .any(|line| matches!(line, AskOf::Look { .. }))
    );
}

#[test]
fn an_app_macos_asks_about_first_is_not_told_as_a_hand_that_is_off() {
    let hand = PlantedHand::that(|what| match what {
        AskOf::Permission { .. } => Does::Tells(ToldOf::Permission {
            is: Permission::ThisAppNot,
        }),
        _ => as_asked(what),
    });
    let desk = with_notes(hand, Duration::ZERO);
    assert_eq!(code(&desk.looks(&desk.turn(1), "Notes")), "permission_off");
    assert_eq!(desk.present()["atWork"][0]["waits"], "app-permission");
    let is_waited_for = true;
    assert_eq!(
        *desk.desk.controls().borrow(),
        Some(crate::control::Shows::NeedsPermission { is_waited_for })
    );
}

#[test]
fn a_helper_that_never_answers_a_look_is_asked_twice_and_then_told_of() {
    let hand = PlantedHand::that(|what| match what {
        AskOf::Look { .. } => Does::Dies,
        _ => as_asked(what),
    });
    let desk = with_notes(hand, Duration::ZERO);
    assert_eq!(code(&desk.looks(&desk.turn(1), "Notes")), "restart_atlas");
    let looks = desk.hand.lines();
    let looks = looks
        .iter()
        .filter(|line| matches!(line, AskOf::Look { .. }));
    assert_eq!(looks.count(), 2);
}

/// Asked again it would be as slow, and to open Atlas anew would not help.
#[test]
fn a_look_that_takes_too_long_is_not_asked_again_and_says_so() {
    let mut hand = PlantedHand::that(|what| match what {
        AskOf::Look { .. } => Does::Waits,
        _ => as_asked(what),
    });
    hand.within = Duration::from_millis(20);
    let desk = with_notes(hand, Duration::ZERO);
    let told = desk.looks(&desk.turn(1), "Notes");
    assert_eq!(code(&told), "look_first");
    assert!(told.contains("did not answer in time"), "{told}");
    let looks = desk.hand.lines().into_iter();
    let looks = looks.filter(|line| matches!(line, AskOf::Look { .. }));
    assert_eq!(looks.count(), 1);
}

/// Notes does not run at the first look, and runs once it was opened.
fn with_notes_closed() -> PlantedDesk {
    let asked = std::sync::atomic::AtomicUsize::new(0);
    let hand = PlantedHand::that(move |what| match what {
        AskOf::Look { .. } if asked.fetch_add(1, Ordering::SeqCst) == 0 => {
            Does::Tells(ToldOf::Refused {
                why: Why::NotRunning,
            })
        }
        _ => as_asked(what),
    });
    with_notes(hand, Duration::ZERO)
}

fn steps_on_disk(desk: &PlantedDesk) -> Vec<Value> {
    let text = std::fs::read_to_string(desk.records().join("record.jsonl")).unwrap_or_default();
    let lines = text.lines().map(serde_json::from_str::<Value>);
    let lines = lines.map(|line| line.expect("each line reads")["step"].take());
    lines.filter(Value::is_object).collect()
}

#[test]
fn an_app_is_opened_by_its_path_with_a_line_before_it_and_one_after() {
    let desk = with_notes_closed();
    let place = desk.records().join("record.jsonl");
    let opens = move || {
        let held = std::fs::read_to_string(&place).expect("a record");
        assert!(held.ends_with("\"became\":\"sent\"}}\n"), "{held}");
        true
    };
    assert!(desk.mac.opens.set(Box::new(opens)).is_ok());
    let turn = desk.turn(1);
    let told = desk.looks(&turn, "Notes");
    assert_eq!(code(&told), "looked");
    assert!(told.contains("atlas-record: "), "{told}");
    assert_eq!(*locked(&desk.mac.opened), [notes().copy.path]);
    let last = steps_on_disk(&desk).pop().expect("a step");
    assert_eq!(
        last,
        json!({ "n": 1, "act": "open", "part": "Notes", "became": "changed" })
    );
    desk.ends(&turn);
    let record = desk.present()["records"][0].take();
    assert_eq!(record["steps"][0]["act"], "open");
    assert_eq!(
        record["ending"],
        json!({ "kind": "changed", "after": "Notes", "new": null })
    );
}

/// In a turn that asks before each write the person has let a look go, and no opening.
#[test]
fn only_a_turn_that_acts_by_itself_opens_an_app() {
    for may in [Reach::Look, Reach::ActOnceAllowed] {
        let desk = with_notes_closed();
        let turn = Turn {
            may,
            ..crate::planted::turn(1, AskedBy::App)
        };
        desk.desk.turn_begins(&turn);
        let told = desk.looks(&turn, "Notes");
        assert!(told.starts_with("not_running\nNothing was done"), "{told}");
        assert!(told.contains("Ask the person to open it"), "{told}");
        assert!(locked(&desk.mac.opened).is_empty(), "{may:?}");
        assert!(steps_on_disk(&desk).is_empty());
    }
}

/// What Mail shows could steer the agent to open an app that acts as it starts.
#[test]
fn a_request_that_read_one_app_is_asked_about_before_it_opens_another() {
    let runs = Arc::new(AtomicBool::new(false));
    let is_open = Arc::clone(&runs);
    let hand = PlantedHand::that(move |what| match what {
        AskOf::Look { app, .. } if app.id.as_str().ends_with("notes") => {
            if is_open.load(Ordering::SeqCst) {
                return as_asked(what);
            }
            Does::Tells(ToldOf::Refused {
                why: Why::NotRunning,
            })
        }
        _ => as_asked(what),
    });
    let item = PlantedItem::with([picked(&notes()), picked(&mail())]);
    let desk = PlantedDesk::tried(&[notes(), mail()], item, hand, Duration::ZERO);
    let opens = move || !runs.swap(true, Ordering::SeqCst);
    assert!(desk.mac.opens.set(Box::new(opens)).is_ok());
    let turn = desk.turn(1);
    desk.looks(&turn, "Mail");
    assert_eq!(code(&desk.looks(&turn, "Notes")), "waiting_for_person");
    assert_eq!(desk.present()["asks"][0]["alsoRead"]["name"], "Mail");
    assert!(locked(&desk.mac.opened).is_empty());
    desk.answers("this-request").expect("it is allowed");
    assert_eq!(code(&desk.looks(&turn, "Notes")), "looked");
    assert_eq!(locked(&desk.mac.opened).len(), 1);
    let at_work = desk.present()["atWork"].clone();
    let waits = at_work.as_array().expect("a list").iter();
    assert!(waits.clone().all(|work| work["waits"] == "nothing"));
}

#[test]
fn an_app_is_not_opened_when_that_cannot_be_written_down() {
    let desk = with_notes_closed();
    std::fs::write(desk.records(), "in its place").expect("a file");
    let told = desk.looks(&desk.turn(1), "Notes");
    assert!(told.contains("cannot write its record"), "{told}");
    assert!(locked(&desk.mac.opened).is_empty());
}

#[test]
fn an_app_that_did_not_start_leaves_a_step_nobody_can_tell_of() {
    let desk = with_notes_closed();
    assert!(desk.mac.opens.set(Box::new(|| false)).is_ok());
    let told = desk.looks(&desk.turn(1), "Notes");
    assert_eq!(code(&told), "not_running");
    let last = steps_on_disk(&desk).pop().expect("a step");
    assert_eq!(last["became"], "unknown");
}

fn replaces(desk: &PlantedDesk, app: &InstalledApp, by: Option<&str>) {
    let signature = by.map(|requirement| Signature {
        requirement: requirement.into(),
        has_known_signer: false,
    });
    locked(&desk.mac.signatures).insert(app.copy.path.clone(), signature);
}

fn requirements_asked_with(desk: &PlantedDesk) -> Vec<String> {
    let lines = desk.hand.lines().into_iter();
    lines
        .filter_map(|line| match line {
            AskOf::Look { requirement, .. } | AskOf::Act { requirement, .. } => Some(requirement),
            _ => None,
        })
        .collect()
}

/// Any program of the account can put another app at the path of a picked one.
#[test]
fn an_app_that_was_replaced_since_it_was_picked_is_asked_for_anew() {
    let desk = desk();
    let turn = desk.turn(1);
    assert_eq!(code(&desk.looks(&turn, "Notes")), "looked");
    replaces(&desk, &notes(), Some("cdhash H\"00\""));
    let told = desk.presses(&turn, "Notes", "Send");
    assert_eq!(code(&told), "waiting_for_person");
    let present = desk.present();
    assert_eq!(present["picks"], json!([]));
    assert_eq!(
        present["asks"][0]["unknownSignerPlace"],
        "/Applications/Notes.app"
    );
    assert_eq!(desk.hand.acts(), 0);
    desk.answers("always").expect("it is allowed");
    assert_eq!(code(&desk.looks(&turn, "Notes")), "looked");
    assert_eq!(
        requirements_asked_with(&desk),
        ["signed as /Applications/Notes.app", "cdhash H\"00\""]
    );
}

#[test]
fn an_app_allowed_for_one_conversation_is_held_to_its_signature_too() {
    let desk = desk();
    let turn = desk.turn(1);
    desk.looks(&turn, "Mail");
    assert_eq!(desk.present()["asks"][0]["unknownSignerPlace"], json!(null));
    // Replaced while the person reads the card: what they allow is what they were asked for.
    replaces(&desk, &mail(), Some("another"));
    desk.answers("this-conversation").expect("it is allowed");
    assert_eq!(code(&desk.looks(&turn, "Mail")), "waiting_for_person");
    replaces(&desk, &mail(), Some("a third"));
    assert_eq!(code(&desk.looks(&turn, "Mail")), "waiting_for_person");
    assert_eq!(desk.present()["asks"].as_array().map(Vec::len), Some(1));
    desk.answers("this-conversation").expect("it is allowed");
    assert_eq!(code(&desk.looks(&turn, "Mail")), "looked");
    assert_eq!(requirements_asked_with(&desk), ["a third"]);
}

#[test]
fn a_pick_kept_without_a_signature_is_none() {
    let mut old = picked(&notes());
    old.requirement = String::new();
    let hand = PlantedHand::that(as_asked);
    let desk = PlantedDesk::tried(&[notes()], PlantedItem::with([old]), hand, Duration::ZERO);
    let told = desk.looks(&desk.turn(1), "Notes");
    assert_eq!(code(&told), "waiting_for_person");
    assert_eq!(desk.present()["picks"], json!([]));
    assert!(desk.hand.lines().is_empty());
}

#[test]
fn an_app_without_a_signature_is_neither_asked_for_nor_picked() {
    let desk = desk();
    replaces(&desk, &mail(), None);
    let told = desk.looks(&desk.turn(1), "Mail");
    assert!(told.starts_with("never\nNothing was done"), "{told}");
    assert_eq!(desk.present()["asks"], json!([]));
    let picked = desk.does("hand_pick", &json!({ "id": "com.apple.mail" }));
    assert_eq!(picked, Err("hand-app-unsigned".into()));
}

/// The one at the path is the picked one, and an earlier version of it still runs.
#[test]
fn a_running_app_that_is_not_the_picked_one_has_to_be_opened_again() {
    let hand = PlantedHand::that(|what| match what {
        AskOf::Look { .. } => Does::Tells(ToldOf::Refused {
            why: Why::NotThePicked,
        }),
        _ => as_asked(what),
    });
    let desk = with_notes(hand, Duration::ZERO);
    let told = desk.looks(&desk.turn(1), "Notes");
    assert_eq!(code(&told), "not_picked");
    assert!(told.contains("quit it and open it again"), "{told}");
    assert_eq!(desk.present()["asks"], json!([]));
}

/// Another program of the account can write the item without a question.
#[test]
fn what_another_program_writes_into_the_item_is_not_taken_over_while_atlas_runs() {
    let desk = desk();
    let turn = desk.turn(1);
    assert_eq!(code(&desk.looks(&turn, "Notes")), "looked");
    let planted = PlantedItem::with([picked(&notes()), picked(&mail())]);
    let planted = locked(&planted.text).clone();
    locked(&desk.item.text).clone_from(&planted);
    assert_eq!(code(&desk.looks(&turn, "Mail")), "waiting_for_person");
    desk.does("hand_unpick", &json!({ "id": "com.apple.notes" }))
        .expect("it is taken off");
    let kept = locked(&desk.item.text).clone().expect("an item");
    assert!(!kept.contains("com.apple.mail"), "{kept}");
    assert_eq!(desk.present()["picks"], json!([]));
    assert_eq!(code(&desk.looks(&turn, "Mail")), "waiting_for_person");
}
