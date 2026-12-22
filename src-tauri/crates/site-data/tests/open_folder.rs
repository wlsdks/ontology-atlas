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

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use confined_files::VaultRoot;
use map_layout::wire::View;
use map_model::wire::{HeldGraph, write_held};
use open_folder::{Cancellation, FolderMessage, OpenFolder};
use serde_json::{Value, json};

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
    let lines = serve_lines(
        &questions
            .iter()
            .map(|line| format!("{line}\n"))
            .collect::<String>(),
    );
    let answers = lines.lines();
    answers
        .map(|line| serde_json::from_str(line).unwrap())
        .collect()
}

fn serve_lines(input: &str) -> String {
    let (mut output, mut errors) = (Vec::new(), Vec::new());
    let exit = site_data::run(
        &["serve".to_string()],
        &mut input.as_bytes(),
        &mut output,
        &mut errors,
    );
    assert_eq!(exit.code(), 0, "{}", String::from_utf8_lossy(&errors));
    String::from_utf8(output).unwrap()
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

#[test]
fn a_numbered_line_takes_its_turn_and_is_answered_under_its_number() {
    let at = |revision: u32| json!({ "openId": 1, "revision": revision });
    let counts = |revision| json!({ "command": "open_vault_validation", "at": at(revision), "ask": { "type": "counts" } });
    let index = json!({ "command": "open_vault_tree_facts", "at": at(1), "question": { "list": "concept-index", "language": "en" } });
    let added = file(
        "capabilities/refund.md",
        Some("---\nkind: capability\ntitle: Refund\ndomain: orders\n---\n"),
    );
    let save = json!({ "command": "open_vault_changed", "openId": 1, "files": [added] });
    let questions = [
        start(),
        index.clone(),
        counts(1),
        save,
        counts(1),
        counts(2),
    ];
    let input = questions
        .iter()
        .zip(1..)
        .map(|(line, number)| format!("{number} {line}\n"));
    let output = serve_lines(&input.collect::<String>());
    let mut answers: Vec<(u32, Value)> = output
        .lines()
        .map(|line| {
            let (number, answer) = line.split_once(' ').unwrap();
            (
                number.parse().unwrap(),
                serde_json::from_str(answer).unwrap(),
            )
        })
        .collect();
    answers.sort_by_key(|&(number, _)| number);
    let numbers: Vec<u32> = answers.iter().map(|&(number, _)| number).collect();
    assert_eq!(numbers, [1, 2, 3, 4, 5, 6]);
    // Asked before the save, so of the folder before it, whenever it is worked out.
    assert_eq!(answers[1].1, serve(&[start(), index])[1]);
    assert_eq!(answers[2].1["ok"]["type"], "counts");
    assert_eq!(answers[4].1, json!({ "error": "stale-revision" }));
    assert_eq!(answers[5].1["ok"]["type"], "counts");
}

#[test]
fn an_open_keeps_the_history_it_was_given_for_every_later_question() {
    let committed = |at: &str| json!({ "exists": true, "lastChangedAt": at, "lastCommit": "a1" });
    let dates = |more: Value| {
        let mut line = json!({ "command": "open_vault_doc_dates", "at": { "openId": 1, "revision": 1 }, "question": { "ask": "dates" } });
        line.as_object_mut()
            .unwrap()
            .extend(more.as_object().unwrap().clone());
        line
    };
    let history = json!({ "others": committed("2026-11-01T09:00:00.000Z") });
    let answers = serve(&[
        start(),
        dates(json!({})),
        json!({ "command": "open_vault_history", "openId": 1, "history": history }),
        dates(json!({})),
        dates(json!({ "uncommitted": ["domains/orders.md"] })),
        dates(json!({ "history": history })),
    ]);
    let notes_dated = |answer: &Value| -> usize {
        let commits = answer["ok"]["commits"].as_array().unwrap().iter();
        commits
            .map(|commit| commit["notes"].as_array().unwrap().len())
            .sum()
    };
    assert_eq!(answers[2]["ok"], Value::Null);
    let counted: Vec<usize> = [1, 3, 4, 5]
        .map(|at: usize| notes_dated(&answers[at]))
        .to_vec();
    // Every note, one without a kind included.
    assert_eq!(counted, [0, 3, 2, 3]);
}

/// The Storefront sample's notes as the browser specs send them, by relative path.
fn storefront() -> Value {
    fn walk(root: &std::path::Path, at: &std::path::Path, files: &mut Vec<Value>) {
        for entry in fs::read_dir(at).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                walk(root, &path, files);
            } else if path.extension().is_some_and(|ext| ext == "md") {
                let relative = path
                    .strip_prefix(root)
                    .unwrap()
                    .to_string_lossy()
                    .replace('\\', "/");
                files.push(file(&relative, Some(&fs::read_to_string(&path).unwrap())));
            }
        }
    }
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../samples/storefront");
    let mut files = Vec::new();
    walk(&root, &root, &mut files);
    json!({ "command": "open_vault_start", "files": files })
}

/// The map's filters through `serve` answer as the app's command does on the same sample: the
/// Review counts the specification names, Code changed not compared rather than 0, Payments
/// offered for "payments", and a domain the folder lost set aside.
#[test]
fn the_map_filters_answer_on_storefront_as_the_app_does() {
    let opened = serve(&[storefront()]);
    let snapshot = opened[0]["ok"]["snapshot"].clone();
    let stamp = json!({ "openId": 1, "revision": 1, "request": 1 });
    let ask = |extra: Value| {
        let mut request = json!({
            "stamp": stamp, "query": "", "kinds": [], "projectIds": [], "limit": 200,
        });
        for (key, value) in extra.as_object().unwrap() {
            request[key] = value.clone();
        }
        json!({ "command": "open_vault_search", "snapshot": snapshot, "request": request })
    };
    let answers = serve(&[
        storefront(),
        ask(json!({ "count": "review" })),
        ask(json!({ "query": "payments", "offer": [] })),
        ask(json!({ "filters": { "domains": ["domain:gone"], "review": ["checked"] } })),
    ]);
    let counts = &answers[1]["ok"];
    assert_eq!(counts["conceptCount"], 125);
    let count = |at: usize| counts["counts"][at].clone();
    assert_eq!(
        count(0),
        json!({ "value": { "key": "review", "value": "needs-decision" }, "count": 1 })
    );
    assert_eq!(count(1)["count"], 1);
    assert_eq!(count(2)["count"], 1);
    assert_eq!(count(3)["count"], 122);
    assert_eq!(
        count(4),
        json!({ "value": { "key": "review", "value": "code-changed" }, "unknown": "not-compared" })
    );
    assert_eq!(
        answers[2]["ok"]["offered"],
        json!({ "values": [{ "key": "domain", "value": "domain:payment" }], "count": 15, "rest": "" })
    );
    let narrowed = &answers[3]["ok"];
    assert_eq!(narrowed["total"], 1);
    assert_eq!(
        narrowed["setAside"],
        json!([{ "value": { "key": "domain", "value": "domain:gone" }, "reason": "missing" }])
    );
}
