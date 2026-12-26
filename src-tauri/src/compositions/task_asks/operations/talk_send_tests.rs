#![expect(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    reason = "a test fails by panicking"
)]

use std::fs;

use act_door::{Attachment, Opens};
use confined_files::fault_points::{Fault, FaultRun};
use serde_json::{Value, json};
use uuid::Uuid;

use crate::compositions::task_asks::operations::{TaskAsks, task_asks::TaskAsksInput};
use crate::compositions::task_asks::tests::{Desk, TASK, act, one, until};

fn standing(desk: &Desk) -> Value {
    let attached = Opens::<TaskAsks>::open(&desk.reads, TaskAsksInput {});
    let page = Attachment::from(attached.unwrap_or_else(|never| match never {}));
    let runtime = tokio::runtime::Builder::new_current_thread()
        .build()
        .unwrap();
    let frame = runtime.block_on(page.next()).unwrap().unwrap();
    let told: Value = serde_json::from_str(&frame).unwrap();
    told["body"]["standings"][0].clone()
}

#[test]
fn a_message_goes_to_the_agent_of_its_terminal_once_and_the_log_says_no_word_of_it() {
    let desk = Desk::with_a_line();
    let acts = desk.acts();
    assert_eq!(standing(&desk)["stands"], "no-turn", "{}", standing(&desk));
    let id = Uuid::new_v4().to_string();
    let give = |id: &str, text: &str| {
        let input =
            json!({ "terminal": desk.terminal(), "id": id, "text": text, "limit": "follows" });
        act(&acts, "talk_send", &input)
    };
    let sent = give(&id, "s3cret WORKS").unwrap();
    assert_eq!(sent[0]["did"], json!({ "kind": "entered" }), "{sent}");
    let again = give(&id, "s3cret WORKS").unwrap();
    assert_eq!(again[0]["did"], json!({ "kind": "known" }), "{again}");
    until("work", || standing(&desk)["stands"] == "works");
    assert_eq!(standing(&desk)["task"], TASK);
    let stopped = act(&acts, "talk_stop", &json!({ "terminal": desk.terminal() }));
    assert_eq!(one(&stopped.unwrap()), "done");
    until("the stop", || standing(&desk)["stands"] == "stopped");
    assert!(
        standing(&desk)["turnEndedAt"].is_string(),
        "{}",
        standing(&desk)
    );
    assert!(!standing(&desk).to_string().contains("s3cret"));

    let logs = fs::read_dir(desk.log()).unwrap();
    let lines = logs.filter_map(|file| fs::read_to_string(file.unwrap().path()).ok());
    let lines: String = lines.collect();
    assert!(!lines.contains("s3cret"), "{lines}");
    for says in ["talk_send", "talk_stop", TASK, r#""became":"known""#] {
        assert!(lines.contains(says), "{says} in {lines}");
    }
}

#[test]
fn each_refusal_has_a_name_in_the_answer_and_in_the_log() {
    let desk = Desk::with_a_line();
    let acts = desk.acts();
    let send = |terminal: &str, id: &str, text: &str| {
        let input = json!({ "terminal": terminal, "id": id, "text": text, "limit": "follows" });
        act(&acts, "talk_send", &input).map(|ended| one(&ended))
    };
    let (terminal, id) = (desk.terminal(), Uuid::new_v4().to_string());
    assert_eq!(send("no terminal", &id, "a"), Err("talk-send-no-talk"));
    assert_eq!(send(&terminal, "no id", "a"), Err("talk-send-no-id"));
    assert_eq!(send(&terminal, &id, " \u{1b} "), Err("talk-send-empty"));
    let over = "a".repeat(20_001);
    assert_eq!(send(&terminal, &id, &over), Err("talk-send-too-long"));
    let stopped = act(&acts, "talk_stop", &json!({ "terminal": terminal }));
    assert_eq!(one(&stopped.unwrap()), "talk-stop-not-working");
    for (shows, code) in [
        ("new look", "talk-send-line-not-found"),
        ("menu", "talk-send-menu-stands"),
    ] {
        desk.agent_does(shows);
        assert_eq!(send(&terminal, &id, "s3cret"), Ok(code.to_owned()));
        let log = fs::read_to_string(desk.log().join("acts.log")).unwrap();
        assert!(log.contains(code) && !log.contains("s3cret"), "{log}");
    }
}

/// The disk is full from the first operation of the act log on.
#[test]
fn a_full_disk_holds_no_stop_back_and_sends_no_message() {
    let desk = Desk::with_a_line();
    let acts = desk.acts();
    let terminal = desk.terminal();
    let give = |text: &str| {
        let id = Uuid::new_v4().to_string();
        let input = json!({ "terminal": terminal, "id": id, "text": text, "limit": "follows" });
        act(&acts, "talk_send", &input).map(|ended| one(&ended))
    };
    assert!(give("WORKS").is_ok());
    until("work", || standing(&desk)["stands"] == "works");
    {
        let _full = FaultRun::under(&desk.log(), 0, Fault::DiskFull);
        let sent = give("while it works");
        assert_eq!(sent.as_deref(), Ok("cannot-record"));
        let stopped = act(&acts, "talk_stop", &json!({ "terminal": terminal }));
        assert_eq!(one(&stopped.unwrap()), "done");
    }
    until("the stop", || standing(&desk)["stands"] == "stopped");
}
