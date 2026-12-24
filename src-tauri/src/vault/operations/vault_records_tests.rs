//! The rounds ledger, the last finished map check and the agent heartbeat, asked for as the page asks.

use serde_json::{Value, json};

use super::asked_page_tests::{Page, with_record};
use crate::test_folder::TestFolder;

const LEDGER: &str = "vault_rounds_ledger";
const CHECK: &str = "vault_finished_check";
const HEARTBEAT: &str = "vault_agent_heartbeat";
const COLLECTIONS: &str = "vault_collections";
const WORK: &str = "vault_agent_work";

const PASS: &str = r#"{"v":1,"id":"p1","startedAt":"2026-12-24T07:00:00Z","endedAt":"2026-12-24T07:00:01Z","outcome":"held"}"#;

/// Each fetch with its file.
const FETCHES: [(&str, &str); 5] = [
    (COLLECTIONS, "library-collections.json"),
    (WORK, "acp-work.jsonl"),
    (LEDGER, "rounds-ledger.jsonl"),
    (CHECK, "map-check-result.json"),
    (HEARTBEAT, "agent-activity.json"),
];

#[test]
fn a_vault_without_the_file_has_none_and_one_that_cannot_be_read_says_so() {
    for (fetch, file) in FETCHES {
        let vault = TestFolder::canonical("vault-records");
        let page = Page::granting(&vault);
        assert_eq!(
            page.answer_of(fetch, &vault).unwrap(),
            json!({ "kind": "absent" }),
            "{fetch}"
        );
        // A folder where the file belongs, on every system.
        std::fs::create_dir_all(vault.join(".ontology-atlas").join(file)).unwrap();
        assert_eq!(
            page.failure_of(fetch, &vault),
            json!({ "code": "vault-record-unreadable", "class": "outside", "retry": { "kind": "ask" } })
        );
        std::fs::remove_dir_all(vault.join(".ontology-atlas")).unwrap();
        let elsewhere = TestFolder::canonical("vault-records-elsewhere");
        assert_eq!(
            page.failure_of(fetch, &elsewhere)["code"],
            "vault-root-not-granted"
        );
    }
}

fn told_of(name: &str, text: &str, fetch: &str) -> Value {
    let vault = TestFolder::canonical("vault-records-newer");
    with_record(&vault, name, text);
    let told = Page::granting(&vault).answer_of(fetch, &vault).unwrap();
    let held = std::fs::read_to_string(vault.join(".ontology-atlas").join(name));
    assert_eq!(held.unwrap(), text, "[T22] a read changes no byte");
    told
}

/// T22: the lines of a newer Atlas are counted, and stay as they are.
#[test]
fn a_newer_rounds_ledger_is_kept_as_it_is() {
    let ledger = format!("{PASS}\n{{\"v\":2,\"run\":\"2027\"}}\nbroken\n");
    let told = told_of("rounds-ledger.jsonl", &ledger, LEDGER);
    assert_eq!(told["passes"].as_array().map(Vec::len), Some(1));
    assert_eq!((&told["newer"], &told["damaged"]), (&json!(1), &json!(1)));
}

/// T22
#[test]
fn a_newer_line_of_the_agent_work_log_is_counted() {
    let newer = include_str!("../../../tests/fixtures/format-plus-one/acp-work.jsonl");
    let told = told_of("acp-work.jsonl", newer, WORK);
    assert_eq!(
        told,
        json!({ "kind": "read", "decisions": [], "newer": 1, "damaged": 0 })
    );
}

#[test]
fn a_file_of_a_newer_atlas_is_told_as_newer_and_never_as_damaged() {
    let finished = include_str!("../../../tests/fixtures/format-plus-one/map-check-result.json");
    let newer = json!({ "kind": "newer" });
    let collections =
        include_str!("../../../tests/fixtures/format-plus-one/library-collections.json");
    assert_eq!(
        told_of("library-collections.json", collections, COLLECTIONS),
        newer
    );
    assert_eq!(told_of("map-check-result.json", finished, CHECK), newer);
    assert_eq!(
        told_of("agent-activity.json", "{\"v\":2,\"at\":7}", HEARTBEAT),
        newer
    );
}
