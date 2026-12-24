use serde_json::{Value, json};

use super::AgentWork;
use crate::VaultRecord;
use crate::log::Pass;

fn read(log: &str) -> Value {
    match AgentWork::read(log.as_bytes(), || false).expect("reads") {
        Pass::ToTheEnd(work) => serde_json::to_value(work).expect("writes"),
        Pass::OutOfTime => panic!("the time was never up"),
    }
}

fn line(change: &Value) -> Value {
    let mut line = json!({
        "v": 1, "id": "session-1:tool-1", "at": "2026-08-22T04:00:00.000Z",
        "updatedAt": "2026-08-22T04:00:00.000Z", "agent": "claude-acp", "request": "관계를 정리해줘",
        "tool": "add_relations", "decision": "allowed", "result": "pending",
        "items": [{ "target": "capabilities/a", "operation": "relate", "relation": null, "fields": [] }],
    });
    for (name, value) in change.as_object().expect("fields") {
        line[name] = value.clone();
    }
    line
}

fn origin(change: &Value) -> Value {
    let mut origin = json!({
        "sessionGeneration": 2, "sessionId": "s-1", "userEventId": "u-1",
        "requestId": 0, "toolCallId": "t-1",
    });
    for (name, value) in change.as_object().expect("fields") {
        origin[name] = value.clone();
    }
    origin
}

fn writer(terminal: &str) -> Value {
    json!({
        "status": "verified", "server": "atlas-vault", "tool": "patch_concept",
        "toolCall": "structured-mcp", "approval": "structured-mcp", "terminal": terminal,
    })
}

fn told(changes: &[Value]) -> Vec<Value> {
    let log: String = changes
        .iter()
        .map(|change| format!("{}\n", line(change)))
        .collect();
    read(&log)["decisions"].as_array().expect("a list").clone()
}

#[test]
fn a_decision_is_told_as_its_last_line_has_it_and_every_other_line_is_counted() {
    let log = [
        line(&json!({})).to_string(),
        "{broken".into(),
        r#"{"v":2,"id":"later"}"#.into(),
        line(&json!({ "updatedAt": "2026-08-22T04:00:02.000Z", "result": "completed" }))
            .to_string(),
    ]
    .join("\n");
    assert_eq!(
        read(&log),
        json!({
            "kind": "read",
            "decisions": [{
                "id": "session-1:tool-1", "updatedAt": "2026-08-22T04:00:02.000Z",
                "agent": "claude-acp", "request": "관계를 정리해줘", "tool": "add_relations",
                "decision": "allowed", "result": "completed", "items": 1,
                "appliedWithoutReview": false,
            }],
            "newer": 1,
            "damaged": 1,
        })
    );
}

#[test]
fn a_line_that_contradicts_itself_tells_nothing() {
    for change in [
        json!({ "decision": "rejected", "result": "completed" }),
        json!({ "decision": "allowed", "result": "not-run" }),
        json!({ "appliedWithoutReview": false }),
        json!({ "decision": "rejected", "result": "not-run", "appliedWithoutReview": true }),
        json!({ "approvedBy": "person" }),
        json!({ "approvedBy": null }),
        json!({ "decision": "rejected", "result": "not-run", "approvedBy": "auto-approve" }),
        json!({ "origin": origin(&json!({ "sessionGeneration": -1 })) }),
        json!({ "origin": null }),
        json!({ "origin": origin(&json!({ "vaultId": " " })) }),
        json!({ "origin": origin(&json!({ "vaultId": null })) }),
        json!({ "origin": origin(&json!({ "vaultId": 7 })) }),
        json!({ "writerCorrelation": writer("pending") }),
        json!({ "origin": origin(&json!({})), "result": "completed", "writerCorrelation": writer("pending") }),
        json!({ "origin": origin(&json!({})), "writerCorrelation": { "status": "verified" } }),
        json!({ "items": [{ "operation": "relate", "fields": [] }] }),
        json!({ "updatedAt": "yesterday" }),
    ] {
        let told = read(&line(&change).to_string());
        assert_eq!(told["decisions"], json!([]), "{change}");
        assert_eq!(told["damaged"], 1, "{change}");
    }
    let whole = [
        json!({ "origin": origin(&json!({})), "result": "completed", "writerCorrelation": writer("completed") }),
        json!({ "id": "b", "origin": origin(&json!({})), "decision": "rejected", "result": "not-run", "writerCorrelation": writer("not-observed") }),
    ];
    assert_eq!(told(&whole).len(), 2);
}

#[test]
fn a_write_no_one_was_asked_about_says_so_and_so_does_a_line_from_before_2026_11_29() {
    for change in [
        json!({ "appliedWithoutReview": true }),
        json!({ "approvedBy": "auto-approve" }),
    ] {
        assert_eq!(told(&[change])[0]["appliedWithoutReview"], true);
    }
}

#[test]
fn the_same_id_from_two_sessions_or_two_requests_is_two_decisions() {
    let origins = [
        json!({}),
        json!({ "sessionGeneration": 3 }),
        json!({ "requestId": "0" }),
        json!({ "requestId": "" }),
        json!({}),
    ];
    let lines = origins.map(|change| json!({ "origin": origin(&change) }));
    assert_eq!(told(&lines).len(), 4);
}

/// An older build left the write pending with the folder's path in the line; this one ended it.
#[test]
fn a_line_that_names_its_folder_and_one_that_does_not_are_one_decision() {
    let pending = json!({
        "origin": origin(&json!({ "vaultId": "/vault" })), "writerCorrelation": writer("pending"),
        "result": "pending",
    });
    let ended = json!({
        "origin": origin(&json!({})), "writerCorrelation": writer("completed"), "result": "completed",
    });
    let told = told(&[pending, ended]);
    assert_eq!(told.len(), 1);
    assert_eq!(told[0]["result"], "completed");
}

#[test]
fn the_last_fifty_are_told_in_the_order_they_changed() {
    let lines: Vec<_> = (0..60)
        .rev()
        .map(|index| json!({ "id": format!("r{index}"), "updatedAt": format!("2026-08-22T04:00:{index:02}Z") }))
        .collect();
    let told = told(&lines);
    assert_eq!(told.len(), 50);
    assert_eq!(
        (&told[0]["id"], &told[49]["id"]),
        (&json!("r10"), &json!("r59"))
    );
}
