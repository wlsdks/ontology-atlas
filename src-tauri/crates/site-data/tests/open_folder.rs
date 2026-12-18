//! `serve`'s open folder: a faked app runtime gets the messages the app's channel carries for the
//! same files, through the same `open-folder` code.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::panic,
    clippy::disallowed_methods,
    reason = "a test file: a bad case should fail the test loudly"
)]

use std::fs;
use std::time::{Duration, UNIX_EPOCH};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use confined_files::VaultRoot;
use map_layout::wire::View;
use map_model::wire::{write_held, HeldGraph};
use open_folder::{Cancellation, FolderMessage, OpenFolder};
use serde_json::{json, Value};

const SAVED_AT_MS: i64 = 1_765_000_000_123;

const NOTES: [(&str, &str); 3] = [
    (
        "domains/orders.md",
        "---\nkind: domain\ntitle: Orders\ncapabilities: [pay]\n---\n\nOrders a shop takes.\n",
    ),
    (
        "capabilities/pay.md",
        "---\nkind: capability\ntitle: Pay\ndomain: orders\n---\n\nTakes a payment.\n",
    ),
    ("notes/plain.md", "# Plain\n\nA note with no kind.\n"),
];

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

fn file(path: &str, text: Option<&str>) -> Value {
    json!({
        "relativePath": path,
        "mtimeMs": SAVED_AT_MS,
        "bytes": text.map(|text| STANDARD.encode(text)),
    })
}

fn start() -> Value {
    let files: Vec<Value> = NOTES
        .iter()
        .map(|(path, text)| file(path, Some(text)))
        .collect();
    json!({ "command": "open_vault_start", "files": files })
}

fn events(answer: &Value) -> Vec<&str> {
    answer["ok"]["messages"]
        .as_array()
        .unwrap()
        .iter()
        .map(|message| message["type"].as_str().unwrap())
        .collect()
}

#[test]
fn an_open_answers_the_messages_the_app_sends_for_the_same_files() {
    let answers = serve(&[start()]);

    let dir = tempfile::tempdir().unwrap();
    for (path, text) in NOTES {
        let written = dir.path().join(path);
        fs::create_dir_all(written.parent().unwrap()).unwrap();
        fs::write(&written, text).unwrap();
        fs::File::options()
            .write(true)
            .open(&written)
            .unwrap()
            .set_modified(UNIX_EPOCH + Duration::from_millis(SAVED_AT_MS.unsigned_abs()))
            .unwrap();
    }
    let root = VaultRoot::open(&dir.path().canonicalize().unwrap()).unwrap();
    let mut messages: Vec<FolderMessage> = Vec::new();
    OpenFolder::new(root, 1).open(&Cancellation::default(), &mut |message: FolderMessage| {
        messages.push(message);
    });

    assert_eq!(answers[0]["ok"]["openId"], 1);
    assert_eq!(
        answers[0]["ok"]["messages"],
        serde_json::to_value(&messages).unwrap()
    );
    assert_eq!(events(&answers[0]).last(), Some(&"ready"));
}

#[test]
fn a_batch_moves_one_revision_and_a_resync_sends_the_folder_again() {
    let retitled = "---\nkind: domain\ntitle: Every order\ncapabilities: [pay]\n---\n\nOrders.\n";
    let answers = serve(&[
        start(),
        json!({ "command": "open_vault_changed", "openId": 1,
                "files": [file("domains/orders.md", Some(retitled))] }),
        json!({ "command": "open_vault_changed", "openId": 1,
                "files": [file("notes/plain.md", None)] }),
        json!({ "command": "open_vault_changed", "openId": 1,
                "files": [file("notes/none.md", None)] }),
        json!({ "command": "open_vault_resync", "openId": 1 }),
    ]);
    let revisions = |answer: &Value| -> Vec<u64> {
        answer["ok"]["messages"]
            .as_array()
            .unwrap()
            .iter()
            .map(|message| message["revision"].as_u64().unwrap())
            .collect()
    };
    assert_eq!(events(&answers[1]), ["changed"]);
    assert_eq!(revisions(&answers[1]), [2]);
    assert!(answers[1]["ok"]["messages"][0].get("ownWrites").is_none());
    let mut saved = file("domains/orders.md", Some(retitled));
    saved["mtimeMs"] = json!(SAVED_AT_MS + 1);
    let own = serve(&[
        start(),
        json!({ "command": "open_vault_changed", "openId": 1, "own": true,
                "files": [saved] }),
    ]);
    assert_eq!(
        own[1]["ok"]["messages"][0]["ownWrites"],
        json!(["domains/orders"])
    );
    assert_eq!(events(&answers[2]), ["changed"]);
    assert_eq!(revisions(&answers[2]), [3]);
    assert!(events(&answers[3]).is_empty(), "nothing changed");
    let resent = events(&answers[4]);
    assert_eq!(resent.first(), Some(&"reset"));
    assert_eq!(resent.last(), Some(&"ready"));
    assert!(revisions(&answers[4]).iter().all(|revision| *revision == 4));
}

#[test]
fn a_path_that_leaves_the_folder_or_an_open_never_made_is_refused() {
    let answers = serve(&[
        json!({ "command": "open_vault_start", "files": [file("../escape.md", Some("x"))] }),
        json!({ "command": "open_vault_changed", "openId": 9, "files": [] }),
        json!({ "command": "open_vault_resync", "openId": 9 }),
        start(),
        json!({ "command": "open_vault_changed", "openId": 1,
                "files": [file("/etc/hosts", Some("x"))] }),
    ]);
    assert_eq!(answers[0]["error"], "file-malformed");
    assert_eq!(answers[1]["error"], "stale-open");
    assert_eq!(answers[2]["error"], "stale-open");
    assert_eq!(answers[4]["error"], "file-malformed");
}

fn search(snapshot: &Value, query: &str) -> Value {
    json!({
        "command": "open_vault_search",
        "snapshot": snapshot,
        "request": {
            "stamp": { "openId": 1, "revision": 1, "request": 1 },
            "query": query, "kinds": [], "projectIds": [], "limit": 10,
        },
    })
}

/// The names a search reads are the held folder's own, numbered in each answer that makes a
/// revision; the app's page sends no snapshot of its own.
#[test]
fn each_revision_answers_with_the_number_its_names_are_searched_by() {
    let retitled = "---\nkind: domain\ntitle: Every order\ncapabilities: [pay]\n---\n\nOrders.\n";
    let opened = serve(&[start()]);
    let first = opened[0]["ok"]["snapshot"].clone();
    assert!(first.is_u64(), "{}", opened[0]);

    let answers = serve(&[
        start(),
        json!({ "command": "open_vault_changed", "openId": 1,
                "files": [file("domains/orders.md", Some(retitled))] }),
        json!({ "command": "open_vault_changed", "openId": 1,
                "files": [file("notes/none.md", None)] }),
        search(&first, "every"),
        search(&first, "orders"),
    ]);
    let second = answers[1]["ok"]["snapshot"].clone();
    assert_ne!(second, first);
    assert!(
        answers[2]["ok"].get("snapshot").is_none(),
        "a batch that changes nothing makes no names"
    );
    assert!(!answers[3]["ok"].to_string().contains("Every order"));
    assert!(answers[4]["ok"].to_string().contains("Orders"));

    let after = serve(&[
        start(),
        json!({ "command": "open_vault_changed", "openId": 1,
                "files": [file("domains/orders.md", Some(retitled))] }),
        search(&second, "every"),
    ]);
    assert!(
        after[2]["ok"].to_string().contains("Every order"),
        "{}",
        after[2]
    );
}

/// The folder is named as open 9 at revision 4 here, as a runtime that counts its own opens does:
/// `at` says which folder is meant, and the body's own count is left unread.
#[test]
fn the_map_is_answered_from_the_folder_held() {
    let held = HeldGraph {
        open_id: 9,
        revision: 4,
        language: "en",
    };
    let body =
        |concepts| STANDARD.encode(write_held(View::Model, 5, held, concepts, None, &[]).bytes);
    let ask = |at: Value, concepts: usize| json!({ "command": "open_vault_layout", "at": at, "body": body(concepts) });
    let now = json!({ "openId": 1, "revision": 1 });
    let answers = serve(&[
        start(),
        ask(now.clone(), 2),
        ask(now, 3),
        ask(json!({ "openId": 1, "revision": 2 }), 2),
    ]);
    let reply = STANDARD.decode(answers[1]["ok"].as_str().unwrap()).unwrap();
    // The view, the number and 0, then after the duration: no project and one domain.
    assert_eq!(reply[..6], [View::Model.tag(), 5, 0, 0, 0, 0]);
    assert_eq!(reply[10..15], [0, 1, 0, 0, 0]);
    assert_eq!(answers[2], json!({ "error": "layout-malformed" }));
    assert_eq!(answers[3], json!({ "error": "stale-revision" }));
}
