use std::fs;

use serde_json::{Value, json};

use crate::compositions::task_asks::tests::{Desk, TASK, offer, press, until};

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
    assert_eq!(desk.decision(1)["message"], "s3cret 이유");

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
