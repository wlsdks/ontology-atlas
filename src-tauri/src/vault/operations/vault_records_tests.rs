//! The rounds ledger, the last finished map check and the agent heartbeat, asked for as the page asks.

use serde_json::{Value, json};

use super::asked_page_tests::{Page, with_record};
use crate::test_folder::TestFolder;

const LEDGER: &str = "vault_rounds_ledger";
const CHECK: &str = "vault_finished_check";
const HEARTBEAT: &str = "vault_agent_heartbeat";
const ANALYSES: &str = "vault_analyses";
const COLLECTIONS: &str = "vault_collections";
const CONNECTORS: &str = "vault_connectors";
const WORK: &str = "vault_agent_work";

const PASS: &str = r#"{"v":1,"id":"p1","startedAt":"2026-12-24T07:00:00Z","endedAt":"2026-12-24T07:00:01Z","outcome":"held"}"#;

/// Each fetch with its file.
const FETCHES: [(&str, &str); 7] = [
    (ANALYSES, "analyses"),
    (COLLECTIONS, "library-collections.json"),
    (CONNECTORS, "connectors.json"),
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
        let place = vault.join(".ontology-atlas").join(file);
        if fetch == ANALYSES {
            with_record(&vault, file, "a file where the folder belongs");
        } else {
            std::fs::create_dir_all(place).unwrap();
        }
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

/// T22: a record is read inside its own folder, as an agent's reading of it is.
#[test]
fn the_newest_answers_are_told_and_a_newer_file_is_counted_and_kept() {
    let run = include_str!(
        "../../../crates/analysis-archive-format/src/fixtures/run-written-by-the-app.txt"
    );
    let newer = include_str!("../../../tests/fixtures/format-plus-one/analysis-record.md");
    let vault = TestFolder::canonical("vault-records-analyses");
    let archive = vault.join(".ontology-atlas/analyses");
    std::fs::create_dir_all(&archive).unwrap();
    let newer_file = "2026-09-05T08-00-00-000Z-95f4ba81-41f7-483b-a617-2a4be815be32.md";
    let run_file = "2026-11-27T09-15-30-123Z-3f2b7c1e-9d4a-4e8b-a1c6-5d0e7f8a9b10.md";
    std::fs::write(archive.join(newer_file), newer).unwrap();
    std::fs::write(archive.join(run_file), run).unwrap();
    let told = Page::granting(&vault).answer_of(ANALYSES, &vault).unwrap();
    assert_eq!(told["runs"].as_array().map(Vec::len), Some(1));
    assert_eq!(
        (&told["hasOlder"], &told["newer"], &told["damaged"]),
        (&json!(false), &json!(1), &json!(0))
    );
    let held = std::fs::read_to_string(archive.join(newer_file)).unwrap();
    assert_eq!(held, newer, "[T22] a read changes no byte");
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
    let connectors = include_str!("../../../tests/fixtures/format-plus-one/connectors.json");
    assert_eq!(told_of("connectors.json", connectors, CONNECTORS), newer);
    assert_eq!(told_of("map-check-result.json", finished, CHECK), newer);
    assert_eq!(
        told_of("agent-activity.json", "{\"v\":2,\"at\":7}", HEARTBEAT),
        newer
    );
}

/// The page learns which variable holds a token typed into the file by hand, and never the token.
#[test]
fn a_token_typed_into_the_connectors_file_never_reaches_the_page() {
    const PLANTED: &str = "ntn_planted_by_hand";
    let row = json!({
        "id": "c1", "name": "notion", "transport": "stdio", "command": "/bin/npx", "token": PLANTED,
        "env": [{ "name": "NOTION_TOKEN", "value": PLANTED }],
        "headers": [{ "name": "Authorization", "value": format!("Bearer {PLANTED}") }],
    });
    let whole = json!({ "version": 1, "connectors": [row] }).to_string();
    let told = told_of("connectors.json", &whole, CONNECTORS);
    let held = json!({
        "name": "NOTION_TOKEN", "secretRef": null, "value": null, "shown": null,
        "hasPlainSecret": true, "isExposed": false, "isSecretName": true,
    });
    assert_eq!(told["rows"][0]["server"]["env"][0], held);
    let cut = whole.trim_end_matches('}');
    let damaged = told_of("connectors.json", cut, CONNECTORS);
    assert_eq!(damaged, json!({ "kind": "damaged" }));
    assert!(!format!("{told}{damaged}").contains(PLANTED));
}
