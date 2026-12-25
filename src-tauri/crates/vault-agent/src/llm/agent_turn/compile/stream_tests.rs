//! What the Library's browser specs replay. `tests/fixtures/local-compile-turns.json` scripts a
//! folder, a request and a model; each turn runs here over that real folder, and
//! `goldens/compile-streams.json` keeps the events and the end it gave.
//! `ATLAS_WRITE_AGENT_TURN_GOLDENS=1` writes the file; without it the file is compared.

use std::collections::{BTreeMap, VecDeque};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use serde_json::{Value, json};

use super::super::tests::fake_provider::LOCAL_MODEL_SHOWN;
use super::protocol::{CompileTurnEnd, CompileTurnRequest};
use super::turn_tests::{audit_lines, recount, start_with};
use crate::llm::http::{Answer, Call, Failure, Stop};
use crate::llm::logged::Transport;
use crate::test_folder::TestFolder;
use model_calls::llm_audit::AuditReservation;

const SCRIPTS: &str = include_str!("../../../../../../../tests/fixtures/local-compile-turns.json");
const STREAMS: &str = "src/llm/agent_turn/goldens/compile-streams.json";
const WRITE_ENV: &str = "ATLAS_WRITE_AGENT_TURN_GOLDENS";
const RECEIPT: &str = "__READ_RECEIPT__";
const CURSOR: &str = "\"__READ_CURSOR__\"";
/// Stands for the time of the run, which a page records.
const COMPILED_AT: &str = "2026-09-11T00:00:00Z";
const NOTE: &str = "HC-CEDAR-483";

/// What the last wiki page read gave the model.
#[derive(Default)]
struct Read {
    receipt: Option<String>,
    cursor: Option<u64>,
}

fn last_read(body: &str) -> Read {
    let parsed: Value = serde_json::from_str(body).unwrap();
    let mut read = Read::default();
    for message in parsed["messages"].as_array().unwrap() {
        let Some(content) = message["content"].as_str() else {
            continue;
        };
        let Ok(reply) = serde_json::from_str::<Value>(content) else {
            continue;
        };
        if let Some(receipt) = reply["receipt"].as_str() {
            read.receipt = Some(receipt.to_string());
        }
        if let Some(cursor) = reply["nextCursor"].as_u64() {
            read.cursor = Some(cursor);
        }
    }
    read
}

/// Answers each request with the script's next reply, and keeps what it was sent.
struct Scripted {
    replies: Mutex<VecDeque<Value>>,
    sent: Mutex<Vec<String>>,
}

impl Transport for Scripted {
    fn post(
        &self,
        _line: &AuditReservation,
        call: &Call<'_>,
        _stop: Stop<'_>,
    ) -> Result<Answer, Failure> {
        let answer = |body: String| Answer {
            status: 200,
            body: body.into(),
            headers: reqwest::header::HeaderMap::default(),
        };
        if call.place.as_str().ends_with("/api/show") {
            return Ok(answer(LOCAL_MODEL_SHOWN.into()));
        }
        let body = std::str::from_utf8(call.body.unwrap()).unwrap();
        let reply = self.replies.lock().unwrap().pop_front().expect("a reply");
        self.sent.lock().unwrap().push(body.to_string());
        let message = match reply {
            Value::String(text) => json!({ "role": "assistant", "content": text }),
            calls => {
                let read = last_read(body);
                let calls: Vec<Value> = calls
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|call| {
                        let mut args = call["args"].to_string();
                        if args.contains(RECEIPT) {
                            args = args.replace(RECEIPT, read.receipt.as_deref().unwrap());
                        }
                        if args.contains(CURSOR) {
                            args = args.replace(CURSOR, &read.cursor.unwrap().to_string());
                        }
                        json!({
                            "id": call["id"], "type": "function",
                            "function": { "name": call["name"], "arguments": args },
                        })
                    })
                    .collect();
                json!({ "role": "assistant", "content": "", "tool_calls": calls })
            }
        };
        Ok(answer(
            json!({ "choices": [{ "message": message }] }).to_string(),
        ))
    }
}

fn folder_of(script: &Value) -> TestFolder {
    let folder = TestFolder::canonical("compile-stream");
    let modified =
        SystemTime::UNIX_EPOCH + Duration::from_millis(script["mtime"].as_u64().unwrap());
    for (name, text) in script["files"].as_object().unwrap() {
        let path = folder.join(name);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, text.as_str().unwrap()).unwrap();
        let file = std::fs::File::options().write(true).open(&path).unwrap();
        file.set_modified(modified).unwrap();
    }
    folder
}

fn request_of(script: &Value, folder: &Path) -> CompileTurnRequest {
    let mut turn = script["turn"].clone();
    turn["vaultPath"] = json!(folder);
    turn["brief"] = json!("Write up the raw sources in this folder.");
    serde_json::from_value(turn).unwrap()
}

/// The run's own receipt and time, replaced by the marks the script and the spec use.
fn settled(value: &Value, receipts: &[String]) -> Value {
    let mut text = value.to_string();
    for receipt in receipts {
        text = text.replace(receipt, RECEIPT);
    }
    let parts: Vec<&str> = text.split("\\ncompiled_at: ").collect();
    let mut out = parts[0].to_string();
    for part in &parts[1..] {
        let (stamp, rest) = part.split_once("\\n").unwrap();
        let before = stamp.starts_with("2026-09-01");
        out += "\\ncompiled_at: ";
        out += if before { stamp } else { COMPILED_AT };
        out += "\\n";
        out += rest;
    }
    serde_json::from_str(&out).unwrap()
}

struct Ran {
    events: Vec<Value>,
    proposals: Value,
    sent: Vec<String>,
    stream: Value,
}

fn run(script: &Value) -> Ran {
    let folder = folder_of(script);
    let runner = Arc::new(Scripted {
        replies: Mutex::new(script["replies"].as_array().unwrap().clone().into()),
        sent: Mutex::default(),
    });
    let name = script["name"].as_str().unwrap();
    let run = start_with(
        &format!("stream-{name}"),
        request_of(script, &folder),
        Arc::clone(&runner) as Arc<dyn Transport>,
    );
    let end = run.end().unwrap();
    assert!(matches!(end, CompileTurnEnd::Done { .. }), "{end:?}");
    let end = serde_json::to_value(end).unwrap();
    let events = run.events.lock().unwrap().clone();
    let sent = runner.sent.lock().unwrap().clone();
    assert!(runner.replies.lock().unwrap().is_empty(), "unused replies");
    let lines: Vec<Value> = audit_lines(&folder)
        .into_iter()
        .filter(|line| line["purpose"] == "agent")
        .collect();
    assert_eq!(lines.len(), sent.len());
    for (line, body) in lines.iter().zip(&sent) {
        let recounted = recount(body);
        assert_eq!(line["scope"]["promptChars"], recounted["promptChars"]);
        assert_eq!(line["scope"]["vaultChars"], recounted["vaultChars"]);
        assert_eq!(line["tools"], recounted["tools"]);
    }
    let receipts: Vec<String> = sent
        .iter()
        .filter_map(|body| last_read(body).receipt)
        .collect();
    let stream = settled(
        &json!({ "name": name, "events": events, "end": end }),
        &receipts,
    );
    Ran {
        events,
        proposals: end["proposals"].clone(),
        sent,
        stream,
    }
}

fn scripts() -> BTreeMap<String, Value> {
    let parsed: Value = serde_json::from_str(SCRIPTS).unwrap();
    parsed["turns"]
        .as_array()
        .unwrap()
        .iter()
        .map(|turn| (turn["name"].as_str().unwrap().to_string(), turn.clone()))
        .collect()
}

#[test]
fn the_browser_specs_replay_what_the_turn_gives() {
    let turns: Vec<Value> = scripts()
        .values()
        .map(|script| run(script).stream)
        .collect();
    let about = format!(
        "What the Rust Compile turn gives for each turn of tests/fixtures/local-compile-turns.json (compile/stream_tests.rs). Written with {WRITE_ENV}=1; compared without it. {RECEIPT} and {COMPILED_AT} stand for the run's own receipt and time."
    );
    let written =
        serde_json::to_string_pretty(&json!({ "about": about, "turns": turns })).unwrap() + "\n";
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join(STREAMS);
    if std::env::var_os(WRITE_ENV).is_some() {
        std::fs::write(&path, &written).unwrap();
    }
    let committed = std::fs::read_to_string(&path).unwrap_or_default();
    assert!(
        committed == written,
        "{STREAMS} differs from what the turn gives; rerun with {WRITE_ENV}=1"
    );
}

/// A note on a page reaches the model only in the reply to the read that opened it.
#[test]
fn a_note_on_a_page_leaves_only_once_the_page_is_read() {
    let ran = run(&scripts()["records"]);
    let held: Vec<bool> = ran.sent.iter().map(|body| body.contains(NOTE)).collect();
    assert_eq!(held, [false, false, true, true, true, true]);
    assert_eq!(ran.proposals[0]["ok"], true);
    assert!(ran.proposals[0]["page"].as_str().unwrap().contains(NOTE));
    assert_eq!(
        ran.events
            .iter()
            .filter(|event| event["kind"] == "toolResult")
            .map(|event| event["name"].as_str().unwrap())
            .collect::<Vec<_>>(),
        [
            "read_source_text",
            "read_wiki_page",
            "read_wiki_page",
            "read_wiki_page",
            "propose_wiki_page"
        ]
    );
}

/// The first source read names the pages it may change, found in the text of every page.
#[test]
fn an_outdated_page_is_found_in_the_folder_and_proposed_at_its_own_path() {
    let ran = run(&scripts()["release-date"]);
    let body: Value = serde_json::from_str(&ran.sent[1]).unwrap();
    let reply = body["messages"]
        .as_array()
        .unwrap()
        .iter()
        .find(|message| message["role"] == "tool")
        .unwrap();
    let reply: Value = serde_json::from_str(reply["content"].as_str().unwrap()).unwrap();
    let related = &reply["relatedPages"];
    assert_eq!(related["searchedPages"], 2);
    assert_eq!(related["fullTextPages"], 2);
    assert!(
        related["candidates"]
            .as_array()
            .unwrap()
            .iter()
            .any(|page| page["slug"] == "wiki/research/release-date")
    );
    assert_eq!(ran.proposals[0]["path"], "wiki/research/release-date.md");
}
