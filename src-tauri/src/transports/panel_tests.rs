use std::sync::{Arc, LazyLock};

use act_door::{CatalogueBuilder, Dispatched, Door, Failure, PanelMint, Turns};
use confined_files::fault_points::{Fault, FaultRun};
use serde_json::json;

use super::{Answer, Became, PanelTransport};
use crate::compositions::task_asks::operations::answers_alone;
use crate::compositions::task_asks::tests::{Desk, until};

/// A process has one, so the tests share it.
static MINT: LazyLock<Arc<PanelMint>> =
    LazyLock::new(|| Arc::new(PanelMint::take().expect("no test installs the app's own panel")));

fn panel_of(desk: &Desk) -> PanelTransport {
    let door = Door::with_log_in(desk.log(), Turns::shared_with_nobody());
    let mut acts = CatalogueBuilder::with_door(door);
    answers_alone(&mut acts, &desk.reads);
    PanelTransport::new(Arc::clone(&MINT), acts.build().unwrap())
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
    assert!(!desk.has_answered(0) || desk.decision(0).is_null());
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
fn it_can_ask_for_nothing_but_an_answer() {
    let desk = Desk::asking(&[command("one")]);
    let panel = panel_of(&desk);
    for name in ["talk_send", "talk_stop", "task_asks", "work_status_cleanup"] {
        let asked = panel.acts.dispatch(&panel.mint.caller(), name, &json!({}));
        assert!(matches!(asked, Err(Failure::UnknownOperation)), "{name}");
    }
    let known = panel.acts.dispatch(
        &panel.mint.caller(),
        super::ACT,
        &json!({ "ask": "press", "id": "none" }),
    );
    assert!(!matches!(
        known,
        Ok(Dispatched::Pending(_)) | Err(Failure::UnknownOperation)
    ));
}
