use std::fs;

use confined_files::fault_points::{Fault, FaultRun};
use serde_json::{Value, json};

use crate::compositions::task_asks::tests::{Desk, TASK, offer, press, until};
use crate::transports::page::tests::APP_LOG;

fn command(command: &str) -> (&'static str, Value) {
    ("Bash", json!({ "command": command }))
}

#[test]
fn an_answer_reaches_the_request_it_was_given_to_once_and_the_log_says_no_word_of_it() {
    let desk = Desk::asking(&[command("s3cret one"), command("two")]);
    let acts = desk.acts();
    let allow = json!({ "kind": "allow-once" });
    let (first, second) = (desk.id_of("s3cret one"), desk.id_of("two"));
    let offered = offer(&acts, &first, &allow).unwrap();
    let doubled = offer(&acts, &first, &allow).unwrap();
    assert_eq!(press(&acts, &offered), "done");
    assert_eq!(press(&acts, &doubled), "task-ask-not-waiting");
    assert_eq!(desk.decision(0), json!({ "behavior": "allow" }));
    let refuse = json!({ "kind": "refuse", "reason": "s3cret 이유" });
    assert_eq!(
        press(&acts, &offer(&acts, &second, &refuse).unwrap()),
        "done"
    );
    assert_eq!(
        desk.decision(1)["message"],
        "The person refused this: s3cret 이유"
    );

    let logs = fs::read_dir(desk.log()).unwrap();
    let lines = logs.filter_map(|file| fs::read_to_string(file.unwrap().path()).ok());
    let lines: String = lines.collect();
    assert!(!lines.contains("s3cret"), "{lines}");
    for says in [
        TASK,
        r#""asked":"command""#,
        r#""answer":"allow""#,
        r#""answer":"refuse""#,
    ] {
        assert!(lines.contains(says), "{says} in {lines}");
    }
}

#[test]
fn a_second_answer_that_differs_changes_nothing_of_the_first() {
    let desk = Desk::asking(&[command("one"), command("two")]);
    let acts = desk.acts();
    let allow = json!({ "kind": "allow-once" });
    let refuse = json!({ "kind": "refuse", "reason": "no" });
    for (n, (asked, first, second)) in [("one", &allow, &refuse), ("two", &refuse, &allow)]
        .into_iter()
        .enumerate()
    {
        let id = desk.id_of(asked);
        let offered = [first, second].map(|answer| offer(&acts, &id, answer).unwrap());
        assert_eq!(press(&acts, &offered[0]), "done");
        assert_eq!(press(&acts, &offered[1]), "task-ask-not-waiting");
        assert_eq!(offer(&acts, &id, second), Err("task-ask-not-waiting"));
        let behavior = ["allow", "deny"][n];
        assert_eq!(desk.decision(n)["behavior"], behavior);
    }
}

#[test]
fn a_request_that_waits_no_more_is_not_answered() {
    let desk = Desk::asking(&[command("one")]);
    let acts = desk.acts();
    let (id, allow) = (desk.id_of("one"), json!({ "kind": "allow-once" }));
    let offered = offer(&acts, &id, &allow).unwrap();
    // The person goes on in the terminal.
    desk.type_in("1");
    until("no request", || desk.asks().is_empty());
    assert_eq!(press(&acts, &offered), "task-ask-not-waiting");
    for gone in [id.as_str(), "no id"] {
        assert_eq!(offer(&acts, gone, &allow), Err("task-ask-not-waiting"));
    }
}

#[test]
fn an_answer_that_does_not_fit_leaves_the_request_waiting() {
    let question = json!({ "questions": [{
        "question": "Which?", "header": "a", "multiSelect": false, "options": [{ "label": "Red" }],
    }] });
    let desk = Desk::asking(&[("AskUserQuestion", question)]);
    let acts = desk.acts();
    let asks = serde_json::to_value(desk.asks()).unwrap();
    let id = asks[0]["id"].as_str().unwrap();
    let press_of = |answer: &Value| press(&acts, &offer(&acts, id, answer).unwrap());
    assert_eq!(
        press_of(&json!({ "kind": "allow-once" })),
        "task-ask-answer-does-not-fit"
    );
    assert_eq!(desk.asks().len(), 1);
    assert_eq!(
        press_of(&json!({ "kind": "choose", "picked": [["초록"]] })),
        "done"
    );
    assert_eq!(
        desk.decision(0)["updatedInput"]["answers"],
        json!({ "Which?": "초록" })
    );
}

/// Every press is on a disk that is full from the first operation of the act log on.
#[test]
fn a_full_disk_lets_no_leave_go_and_still_sends_a_refusal() {
    let desk = Desk::asking(&[command("one"), command("two")]);
    let acts = desk.acts();
    let (one, two) = (desk.id_of("one"), desk.id_of("two"));
    let leave = offer(&acts, &one, &json!({ "kind": "allow-once" })).unwrap();
    let refusal = json!({ "kind": "refuse", "reason": "no" });
    let refusal = offer(&acts, &two, &refusal).unwrap();
    {
        let _full = FaultRun::under(&desk.log(), 0, Fault::DiskFull);
        let leaves = press(&acts, &leave);
        assert_eq!(leaves, "task-ask-leave-not-noted", "[R-TURN-18]");
        let waits = desk.asks().len() == 2 && !desk.has_answered(0);
        assert!(waits, "[R-TURN-18] a leave went without its line");
        assert_eq!(press(&acts, &refusal), "done");
        assert_eq!(desk.asks().len(), 1);
    }
    let leave = offer(&acts, &one, &json!({ "kind": "allow-once" })).unwrap();
    assert_eq!(press(&acts, &leave), "done");
    assert_eq!(desk.decision(0)["behavior"], "allow");
    assert_eq!(desk.decision(1)["message"], "The person refused this: no");
}

#[test]
fn no_word_of_a_conversation_reaches_a_log_or_a_file_of_atlas() {
    log::set_logger(&APP_LOG).expect("no other test of this process keeps a log");
    log::set_max_level(log::LevelFilter::Trace);
    let said = |event: &str, fields: Value| {
        let mut report = fields;
        report["hook_event_name"] = json!(event);
        report
    };
    let desk = Desk::reporting(&[
        said("UserPromptSubmit", json!({ "prompt": "s3cret" })),
        said(
            "MessageDisplay",
            json!({ "turn_id": "t", "message_id": "m", "index": 0, "final": true, "delta": "s3cret" }),
        ),
        said(
            "Stop",
            json!({ "last_assistant_message": "s3cret", "background_tasks": {} }),
        ),
        said(
            "PermissionRequest",
            json!({ "tool_name": "Bash", "tool_input": { "command": "s3cret" } }),
        ),
        said(
            "PermissionRequest",
            json!({ "tool_name": "Bash", "tool_input": { "command": "s3cret too" } }),
        ),
    ]);
    let acts = desk.acts();
    let id = desk.id_of("s3cret");
    let refuse = json!({ "kind": "refuse", "reason": "s3cret" });
    let offered = offer(&acts, &id, &refuse).unwrap();
    {
        let _fails = FaultRun::under(&desk.log(), 0, Fault::DiskFull);
        assert_eq!(press(&acts, &offered), "done");
    }
    let allow = json!({ "kind": "allow-once" });
    let offered = offer(&acts, &desk.id_of("s3cret too"), &allow).unwrap();
    assert_eq!(press(&acts, &offered), "done");
    let logged = APP_LOG.0.lock().unwrap().join("\n");
    assert!(!logged.contains("s3cret"), "{logged}");
    let logs = fs::read_dir(desk.log()).unwrap();
    let lines = logs.filter_map(|file| fs::read_to_string(file.unwrap().path()).ok());
    assert!(!lines.collect::<String>().contains("s3cret"));
    let kept = desk.log().parent().unwrap().join("home/started-work");
    let kept = fs::read_dir(kept).unwrap();
    let kept = kept.filter_map(|file| fs::read_to_string(file.unwrap().path()).ok());
    assert!(!kept.collect::<String>().contains("s3cret"));
}
