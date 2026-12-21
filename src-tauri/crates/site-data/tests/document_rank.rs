//! `serve`'s `open_vault_rank_documents` over the shared snapshot fixture, which the app's command
//! reads too: the faked app runtime ranks the documents palette with the app's own code, the texts
//! it would read carried in the line.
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

fn rank(request: &Value, files: &Value) -> Value {
    json!({ "command": "open_vault_rank_documents", "snapshot": 1, "request": request, "files": files })
}

#[test]
fn documents_rank_by_their_fields_and_by_the_texts_the_line_carries() {
    let stamp = json!({ "openId": 3, "revision": 1, "request": 1 });
    let answers = serve(&[
        snapshot_line(),
        rank(
            &json!({ "stamp": stamp, "query": "receipt", "limit": 15 }),
            &json!({}),
        ),
        rank(
            &json!({ "stamp": stamp, "query": "midnight", "limit": 15, "bodies": { "rootPath": "/nowhere", "documents": [0, 1] } }),
            &json!({ "1": "---\ntitle: Café notes\n---\nThe café closes at midnight." }),
        ),
        rank(
            &json!({ "stamp": stamp, "query": "notes", "limit": 15, "kept": STANDARD.encode([0b01]) }),
            &json!({}),
        ),
        rank(
            &json!({ "stamp": stamp, "query": "notes", "limit": 15, "kept": STANDARD.encode([1, 0]) }),
            &json!({}),
        ),
    ]);
    assert_eq!(
        answers[1],
        json!({ "ok": { "stamp": stamp, "rows": [{ "document": 0, "score": 2.0, "summary": { "start": 21, "end": 28 } }] } })
    );
    // The first paragraph's word (20 - 18) and the body's word (1 + 0.9 - 19 / 10,000).
    assert_eq!(
        answers[2]["ok"]["rows"],
        json!([{ "document": 1, "score": 3.8981, "body": { "text": "The café closes at midnight.", "mark": { "start": 19, "end": 27 } } }])
    );
    assert_eq!(answers[3]["ok"]["rows"], json!([]));
    assert_eq!(answers[4], json!({ "error": "search-malformed" }));
}
