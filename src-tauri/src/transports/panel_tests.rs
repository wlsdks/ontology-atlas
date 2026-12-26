use std::sync::{Arc, LazyLock};

use std::fs;

use act_door::{Door, PanelMint, Turns};
use confined_files::fault_points::{Fault, FaultRun};
use serde_json::json;

use super::{Answer, Became, PanelTransport};
use crate::compositions::task_asks::from_menu_bar::answers_alone;
use crate::compositions::task_asks::operations::{TalkSend, TaskAskAnswer};
use crate::compositions::task_asks::tests::{Desk, until};
use atlas_contract::Operation;

/// A process has one, so the tests share it.
static MINT: LazyLock<Arc<PanelMint>> =
    LazyLock::new(|| Arc::new(PanelMint::take().expect("no test installs the app's own panel")));

fn panel_of(desk: &Desk) -> PanelTransport {
    let door = Door::with_log_in(desk.log(), Turns::shared_with_nobody());
    PanelTransport::new(Arc::clone(&MINT), door, TaskAskAnswer::NAME, |acts| {
        answers_alone(acts, &desk.reads);
    })
}

fn pressed(panel: &PanelTransport, ask: &str, answer: Answer) -> Became {
    let pool = tokio::runtime::Builder::new_multi_thread()
        .enable_time()
        .build()
        .unwrap();
    pool.block_on(panel.answer(ask, answer))
}

fn command(command: &str) -> (&'static str, serde_json::Value) {
    ("Bash", json!({ "command": command }))
}

#[test]
fn a_press_answers_the_request_it_stands_under_and_no_other() {
    let desk = Desk::asking(&[command("one"), command("two"), command("three")]);
    let panel = panel_of(&desk);
    let (one, two) = (desk.id_of("one"), desk.id_of("two"));
    assert_eq!(pressed(&panel, &one, Answer::AllowOnce), Became::Sent);
    assert_eq!(desk.decision(0), json!({ "behavior": "allow" }));
    assert_eq!(pressed(&panel, &two, Answer::Deny), Became::Sent);
    assert_eq!(desk.decision(1)["behavior"], "deny");
    assert_eq!(desk.asks().len(), 1);
    assert!(!desk.has_answered(2));
}

/// Criterion 6 of `docs/specs/2026-12-25-menu-bar-control-tower.md`.
#[test]
fn a_press_after_the_terminal_was_answered_sends_nothing_and_says_so() {
    let desk = Desk::asking(&[command("one")]);
    let panel = panel_of(&desk);
    let one = desk.id_of("one");
    desk.type_in("1");
    until("no request", || desk.asks().is_empty());
    for answer in [Answer::AllowOnce, Answer::Deny] {
        assert_eq!(pressed(&panel, &one, answer), Became::TooLate);
    }
    until("a hook that ended with nothing said", || {
        desk.said_nothing(0)
    });
    assert!(!desk.has_answered(0));
}

#[test]
fn a_second_press_changes_nothing_of_the_first() {
    let desk = Desk::asking(&[command("one")]);
    let panel = panel_of(&desk);
    let one = desk.id_of("one");
    assert_eq!(pressed(&panel, &one, Answer::Deny), Became::Sent);
    assert_eq!(pressed(&panel, &one, Answer::AllowOnce), Became::TooLate);
    assert_eq!(desk.decision(0)["behavior"], "deny");
}

#[test]
fn a_leave_waits_for_room_on_the_disk_and_a_refusal_does_not() {
    let desk = Desk::asking(&[command("one")]);
    let panel = panel_of(&desk);
    let one = desk.id_of("one");
    let _full = FaultRun::under(&desk.log(), 0, Fault::DiskFull);
    assert_eq!(pressed(&panel, &one, Answer::AllowOnce), Became::NotNoted);
    assert!(!desk.has_answered(0));
    assert_eq!(pressed(&panel, &one, Answer::Deny), Became::Sent);
}

#[test]
fn it_answers_nothing_but_a_plain_command() {
    let desk = Desk::asking(&[
        ("ExitPlanMode", json!({ "plan": "1. all" })),
        ("Write", json!({ "file_path": "/etc/x", "content": "x" })),
        ("WebSearch", json!({ "query": "x" })),
        ("Bash", json!({ "command": "ls", "runAs": "root" })),
    ]);
    let panel = panel_of(&desk);
    let asks = serde_json::to_value(desk.asks()).unwrap();
    let asks = asks.as_array().unwrap();
    assert_eq!(asks.len(), 4);
    for (ask, answer) in asks
        .iter()
        .zip([Answer::AllowOnce, Answer::Deny].into_iter().cycle())
    {
        let id = ask["id"].as_str().unwrap();
        assert_eq!(pressed(&panel, id, answer), Became::NotSent, "{ask}");
    }
    assert_eq!(desk.asks().len(), 4);
}

#[test]
#[should_panic(expected = "the panel answers and does nothing else")]
fn it_takes_no_other_act() {
    let desk = Desk::asking(&[command("one")]);
    let door = Door::with_log_in(desk.log(), Turns::shared_with_nobody());
    PanelTransport::new(Arc::clone(&MINT), door, TaskAskAnswer::NAME, |acts| {
        answers_alone(acts, &desk.reads);
        acts.act::<TalkSend>(desk.reads.clone());
    });
}

#[test]
fn the_act_log_says_that_it_came_from_the_menu_bar() {
    let desk = Desk::asking(&[command("one")]);
    let panel = panel_of(&desk);
    let one = desk.id_of("one");
    assert_eq!(pressed(&panel, &one, Answer::AllowOnce), Became::Sent);
    let files = fs::read_dir(desk.log()).unwrap();
    let lines = files.filter_map(|file| fs::read_to_string(file.unwrap().path()).ok());
    let lines: String = lines.collect();
    assert!(lines.contains(r#""from":"menu-bar""#), "{lines}");
}
