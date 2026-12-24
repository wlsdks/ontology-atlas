use serde_json::{Value, json};

use super::HeartbeatRead;
use crate::VaultRecord;
use crate::log::Pass;

fn read(text: &str) -> Value {
    match HeartbeatRead::read(text.as_bytes(), || false).expect("reads") {
        Pass::ToTheEnd(read) => serde_json::to_value(read).expect("writes"),
        Pass::OutOfTime => panic!("the time was never up"),
    }
}

fn heartbeat() -> Value {
    json!({
        "agent": " codex ", "state": "editing",
        "focus": { "summary": "Write the reader", "ontologySlug": "capabilities/agent", "files": ["src/a.ts", 7, " "] },
        "plan": ["", "Write it", "Prove it"],
        "evidence": { "mcp": ["query_ontology", " patch_concept "], "source": ["src/a.ts"] },
        "updatedAt": "2026-07-13T00:00:00.000Z",
        "mapAnalysis": { "id": "press", "until": "2026-07-13T00:15:00.000Z" },
    })
}

#[test]
fn a_heartbeat_tells_what_the_agent_does_and_until_when_that_says_anything() {
    let told = json!({ "kind": "written", "heartbeat": {
        "agent": "codex", "state": "editing", "summary": "Write the reader",
        "concept": "capabilities/agent", "files": ["src/a.ts"], "nextStep": "Write it",
        "lastTool": "patch_concept", "byAtlas": false, "updatedAt": "2026-07-13T00:00:00.000Z",
        "staleAt": "2026-07-13T00:05:00.000Z",
    } });
    assert_eq!(read(&heartbeat().to_string()), told);
    let mut named = heartbeat();
    named["v"] = json!(1);
    assert_eq!(read(&named.to_string()), told);
    named["byAtlas"] = json!(true);
    assert_eq!(read(&named.to_string())["heartbeat"]["byAtlas"], true);
}

#[test]
fn a_heartbeat_needs_an_agent_a_known_state_and_a_time() {
    let least = json!({ "agent": "codex", "state": "blocked", "updatedAt": "2026-07-13T00:00:00Z", "focus": "all" });
    let told = read(&least.to_string());
    assert_eq!(told["kind"], "written");
    assert_eq!(told["heartbeat"]["files"], json!([]));
    assert_eq!(told["heartbeat"]["summary"], json!(null));
    for (field, value) in [
        ("agent", json!(" ")),
        ("state", json!("thinking")),
        ("updatedAt", json!("just now")),
        ("v", json!("two")),
    ] {
        let mut broken = least.clone();
        broken[field] = value;
        assert_eq!(
            read(&broken.to_string()),
            json!({ "kind": "damaged" }),
            "{field}"
        );
    }
    for broken in ["", "{ nope", "[]"] {
        assert_eq!(read(broken), json!({ "kind": "damaged" }), "{broken}");
    }
}

#[test]
fn a_heartbeat_of_a_newer_atlas_is_newer_even_past_the_size_of_one() {
    let mut newer = heartbeat();
    newer["v"] = json!(2);
    assert_eq!(read(&newer.to_string()), json!({ "kind": "newer" }));
    let large = json!({ "padding": "a".repeat(2 * 1024 * 1024), "v": 2 });
    assert_eq!(read(&large.to_string()), json!({ "kind": "newer" }));
}

#[test]
fn a_request_the_page_cut_inside_an_emoji_still_tells_the_agent_at_work() {
    let text = heartbeat().to_string();
    let told = read(&text.replace("Write the reader", r"ship it \ud83d"));
    assert_eq!(told["heartbeat"]["summary"], "ship it \u{fffd}");
}
