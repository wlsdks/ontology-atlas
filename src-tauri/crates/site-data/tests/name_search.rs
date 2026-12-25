//! `serve`'s name commands against what the TypeScript matchers answered before they were deleted
//! (`src/shared/lib/open-vault/search-parity-fixture.json`), the table the app's own commands are
//! held to (`src-tauri/crates/vault-screens/src/open_vault/search_tests.rs`): the faked app runtime of the browser tests
//! must answer a search exactly as the app does.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test file: a bad case should fail the test loudly"
)]

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde_json::{Value, json};

const FIXTURE: &str =
    include_str!("../../../../src/shared/lib/open-vault/search-parity-fixture.json");

/// Every answer of one `serve` run, in the order asked.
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
    let answers: Vec<Value> = String::from_utf8(output)
        .unwrap()
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    assert_eq!(answers.len(), questions.len());
    answers
}

fn fixture() -> Value {
    serde_json::from_str(FIXTURE).unwrap()
}

fn snapshot_line(fixture: &Value) -> Value {
    let hex = fixture["bytesHex"].as_str().unwrap();
    let bytes: Vec<u8> = (0..hex.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(&hex[at..at + 2], 16).unwrap())
        .collect();
    json!({ "command": "open_vault_snapshot", "bytes": STANDARD.encode(bytes) })
}

fn stamp(request: usize) -> Value {
    json!({ "openId": 4, "revision": 2, "request": request })
}

fn list(value: &Value) -> &Vec<Value> {
    value.as_array().unwrap()
}

/// A question beside the answer it must get.
type Case = (Value, Value);

/// Asks every question and lists the ones answered otherwise.
fn assert_answered(first: &[Value], cases: &[Case]) {
    let asked: Vec<Value> = first
        .iter()
        .cloned()
        .chain(cases.iter().map(|(question, _)| question.clone()))
        .collect();
    let answers = serve(&asked);
    let differing: Vec<String> = cases
        .iter()
        .zip(&answers[first.len()..])
        .filter(|((_, expected), answer)| *answer != expected)
        .map(|((question, expected), answer)| format!("{question}: {answer} expected {expected}"))
        .collect();
    assert!(differing.is_empty(), "{}", differing.join("\n"));
}

#[test]
fn every_captured_search_filter_and_near_title_is_answered_as_the_app_answers_it() {
    let fixture = fixture();
    let chips = list(&fixture["chipKinds"]);
    let drawn = json!([
        "project",
        "domain",
        "capability",
        "element",
        "other",
        "unknown"
    ]);
    let mut cases: Vec<Case> = Vec::new();
    for query in list(&fixture["queries"]) {
        for (mask, page) in list(&query["pages"]).iter().enumerate() {
            let pressed: Vec<&Value> = chips
                .iter()
                .enumerate()
                .filter(|(bit, _)| mask & (1 << bit) != 0)
                .map(|(_, kind)| kind)
                .collect();
            let kinds = if pressed.is_empty() {
                drawn.clone()
            } else {
                json!(pressed)
            };
            let number = cases.len() + 1;
            let question = json!({
                "command": "open_vault_search",
                "snapshot": 1,
                "request": { "stamp": stamp(number), "query": query["query"], "kinds": kinds, "projectIds": [], "limit": fixture["resultLimit"] },
            });
            cases.push((
                question,
                json!({ "ok": search_reply(&fixture, page, number) }),
            ));
        }
        for name in ["concepts", "documents"] {
            let number = cases.len() + 1;
            let question = json!({
                "command": "open_vault_name_filter",
                "snapshot": 1,
                "request": { "stamp": stamp(number), "list": name, "query": query["query"] },
            });
            let kept = filter_reply(number, list(&fixture[name]).len(), list(&query[name]));
            cases.push((question, json!({ "ok": STANDARD.encode(kept) })));
        }
    }
    for probe in list(&fixture["similar"]) {
        let number = cases.len() + 1;
        let question = json!({
            "command": "open_vault_similar_title",
            "snapshot": 1,
            "request": { "stamp": stamp(number), "list": "concepts", "title": probe["title"], "kind": probe["kind"] },
        });
        let mut reply = json!({ "stamp": stamp(number) });
        if let Some(found) = probe["found"].as_array() {
            reply["found"] = json!({ "position": found[0], "score": found[1].as_f64() });
        }
        cases.push((question, json!({ "ok": reply })));
    }
    assert_answered(&[snapshot_line(&fixture)], &cases);
}

/// A captured position or count.
fn count_in(value: &Value) -> usize {
    usize::try_from(value.as_u64().unwrap()).unwrap()
}

/// The reply of a captured page: its rows are `[position, score, field code, text index]`, and a
/// kind the snapshot cannot name counts as `other`.
fn search_reply(fixture: &Value, page: &Value, number: usize) -> Value {
    let rows: Vec<Value> = list(&page["rows"])
        .iter()
        .map(|row| {
            let mut shown = json!({ "node": row[0], "score": row[1] });
            if let Some(field) = row[2].as_u64() {
                let field = ["name", "summary", "id"][usize::try_from(field).unwrap()];
                let text = &fixture["texts"][count_in(&row[3])];
                shown["matched"] = json!({ "field": field, "text": text });
            }
            shown
        })
        .collect();
    let named = [
        "project",
        "domain",
        "capability",
        "element",
        "document",
        "vault-readme",
        "other",
        "unknown",
    ];
    let mut by_kind = serde_json::Map::new();
    for total in list(&page["totalByKind"]) {
        let kind = total[0].as_str().unwrap();
        let kind = if named.contains(&kind) { kind } else { "other" };
        let count = by_kind.get(kind).and_then(Value::as_u64).unwrap_or(0);
        by_kind.insert(kind.into(), json!(count + total[1].as_u64().unwrap()));
    }
    let concepts = list(&fixture["concepts"]).len();
    json!({ "stamp": stamp(number), "conceptCount": concepts, "rows": rows, "total": page["total"], "totalByKind": by_kind })
}

/// The reply bytes of a filter keeping the entries at `positions`.
fn filter_reply(number: usize, count: usize, positions: &[Value]) -> Vec<u8> {
    let mut bytes: Vec<u8> = [
        4,
        2,
        u32::try_from(number).unwrap(),
        u32::try_from(count).unwrap(),
    ]
    .iter()
    .flat_map(|part| part.to_le_bytes())
    .collect();
    let mut bits = vec![0u8; count.div_ceil(8)];
    for position in positions {
        let position = count_in(position);
        bits[position / 8] |= 1 << (position % 8);
    }
    bytes.extend(bits);
    bytes
}

#[test]
fn every_captured_project_search_lists_the_projects_the_app_lists_for_its_layer() {
    let fixture = fixture();
    let mut questions = vec![snapshot_line(&fixture)];
    let mut expected: Vec<&Value> = Vec::new();
    for case in list(&fixture["projectCases"]) {
        for (layer, is_hub) in [("all", None), ("hub", Some(true)), ("non-hub", Some(false))] {
            expected.push(&case["layers"][layer]);
            let mut request =
                json!({ "stamp": stamp(expected.len()), "query": case["query"], "limit": 20 });
            if let Some(is_hub) = is_hub {
                request["isHub"] = json!(is_hub);
            }
            questions.push(
                json!({ "command": "open_vault_rank_projects", "snapshot": 1, "request": request }),
            );
        }
    }
    for (at, (answer, expected)) in serve(&questions)[1..].iter().zip(expected).enumerate() {
        let reply = &answer["ok"];
        let rows: Vec<Value> = list(&reply["rows"])
            .iter()
            .map(|row| json!([row["project"], row["score"], row["source"], row["text"]]))
            .collect();
        assert_eq!(&json!(rows), expected, "{}", questions[at + 1]);
        assert_eq!(reply["stamp"], stamp(at + 1));
        assert!(count_in(&reply["total"]) >= rows.len());
    }
}

#[test]
fn a_refused_question_answers_the_apps_code_and_the_last_eight_snapshots_are_held() {
    let fixture = fixture();
    let filter = |snapshot: u32| {
        json!({
            "command": "open_vault_name_filter",
            "snapshot": snapshot,
            "request": { "stamp": stamp(1), "list": "documents", "query": "atlas" },
        })
    };
    let mut questions = vec![snapshot_line(&fixture); 9];
    questions.extend([
        filter(1),
        filter(2),
        filter(9),
        filter(10),
        json!({ "command": "open_vault_snapshot", "bytes": STANDARD.encode([3, 0, 0]) }),
        json!({ "command": "open_vault_rank_projects", "snapshot": 1, "request": { "stamp": stamp(1), "query": "a", "limit": 20 } }),
        json!({ "command": "open_vault_search", "snapshot": 9 }),
    ]);
    let answers = serve(&questions);
    assert_eq!(answers[8], json!({ "ok": { "snapshot": 9, "openId": 0 } }));
    assert_eq!(answers[9], json!({ "error": "snapshot-not-held" }));
    assert!(answers[10]["ok"].is_string(), "{}", answers[10]);
    assert_eq!(answers[11], answers[10]);
    assert_eq!(answers[12], json!({ "error": "snapshot-not-held" }));
    assert_eq!(answers[13], json!({ "error": "snapshot-malformed" }));
    assert_eq!(answers[14], json!({ "error": "snapshot-not-held" }));
    let no_request = answers[15]["error"].as_str().unwrap();
    assert!(
        no_request.starts_with("request-malformed: "),
        "{no_request}"
    );
}
