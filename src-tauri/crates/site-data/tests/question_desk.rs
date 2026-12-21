//! `serve`'s `open_vault_question_desk` over the shared snapshot fixture: the faked app runtime
//! answers the Library's question desk with the app's own code, the pages and sources it would
//! read carried in the line.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    reason = "a test file: a bad case should fail the test loudly"
)]

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde_json::{Value, json};

const FIXTURE: &str = include_str!("../../../../src/shared/lib/open-vault/snapshot-fixture.json");

fn serve(questions: &[Value]) -> Vec<Value> {
    let input: String = questions.iter().map(|line| format!("{line}\n")).collect();
    let (mut output, mut errors) = (Vec::new(), Vec::new());
    let exit = site_data::run(
        &["serve".to_string()],
        &mut input.as_bytes(),
        &mut output,
        &mut errors,
    );
    assert_eq!(exit.code(), 0, "{}", String::from_utf8_lossy(&errors));
    String::from_utf8(output)
        .unwrap()
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect()
}

fn snapshot_line() -> Value {
    let fixture: Value = serde_json::from_str(FIXTURE).unwrap();
    let hex = fixture["bytesHex"].as_str().unwrap();
    let bytes: Vec<u8> = (0..hex.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(&hex[at..at + 2], 16).unwrap())
        .collect();
    json!({ "command": "open_vault_snapshot", "bytes": STANDARD.encode(bytes) })
}

fn file(text: &str, mtime: u64) -> Value {
    json!({ "mtimeMs": mtime, "bytes": STANDARD.encode(text) })
}

#[test]
fn a_question_answers_claims_and_passages_from_the_files_the_line_carries() {
    let stamp = json!({ "openId": 3, "revision": 1, "request": 1 });
    let page = "---\ntitle: Café notes\nsource_hash:\n  sources/hours.md: abc\n---\n## Facts\n- The café closes at midnight. [[src:sources/hours.md#l2]]\n";
    let request = json!({
        "stamp": stamp,
        // Only `notes/café.md`, the second document.
        "pages": STANDARD.encode([0b10]),
        "sources": [
            { "path": "sources/hours.md", "bytes": 40, "mtime": 7 },
            { "path": "sources/moved.md", "bytes": 40, "mtime": 7 },
            { "path": "sources/gone.md", "bytes": 40, "mtime": 7 },
        ],
        "question": "when does the café close",
    });
    let files = json!({
        "notes/café.md": file(page, 1),
        "sources/hours.md": file("# Hours\nThe café closes at midnight on weekdays.\n", 7),
        "sources/moved.md": file("# Moved\nclose\n", 8),
    });
    let answers = serve(&[
        snapshot_line(),
        json!({ "command": "open_vault_question_desk", "snapshot": 1, "request": request, "files": files }),
    ]);
    let reply = &answers[1]["ok"];
    assert_eq!(reply["plannedSources"], 3, "{reply}");
    assert_eq!(reply["changedSources"], 1);
    assert_eq!(reply["unreadableSources"], 1);
    let found = &reply["found"];
    assert_eq!(found["readPages"], 1);
    assert_eq!(found["terms"], json!(["café", "close"]));
    let leads = found["leads"].as_array().unwrap();
    assert_eq!(leads[0]["kind"], "claim", "{leads:?}");
    assert_eq!(leads[0]["claim"]["pageTitle"], "Café notes");
    assert_eq!(leads[0]["claim"]["citations"][0]["anchor"], "l2");
    assert_eq!(
        leads[0]["claim"]["recordedHashes"]["sources/hours.md"],
        "abc"
    );
    assert_eq!(leads[0]["pieces"], json!(["café", "close"]));
    assert!(
        leads
            .iter()
            .any(|lead| lead["kind"] == "source" && lead["hit"]["path"] == "sources/hours.md")
    );
}

#[test]
fn a_read_alone_finds_nothing_and_wrong_bits_are_refused() {
    let stamp = json!({ "openId": 3, "revision": 1, "request": 1 });
    let answers = serve(&[
        snapshot_line(),
        json!({ "command": "open_vault_question_desk", "snapshot": 1, "request": { "stamp": stamp, "pages": STANDARD.encode([0b11]), "sources": [] } }),
        json!({ "command": "open_vault_question_desk", "snapshot": 1, "request": { "stamp": stamp, "pages": STANDARD.encode([0, 0]), "sources": [], "question": "x" } }),
    ]);
    assert_eq!(answers[1]["ok"]["plannedSources"], 0);
    assert!(answers[1]["ok"].get("found").is_none());
    assert_eq!(answers[2]["error"], "search-malformed");
}
