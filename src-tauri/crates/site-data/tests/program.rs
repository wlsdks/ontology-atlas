//! The built program against the case table both languages read
//! (`tests/fixtures/map-wire-cases.json`): `layout` answers each request with the table's
//! reply and `layout --seeded` with its seeded reply, a request about a held folder aside; a malformed or oversized request and a wrong
//! command line are refused with their exit status; `serve` answers each line in order, a malformed
//! one with an error.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test file: a bad case should fail the test loudly"
)]

use std::io::{BufRead, BufReader, Read, Write};
use std::process::{Command, Output, Stdio};

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use map_layout::wire::LAYOUT_REQUEST_BYTES_MAX;
use serde_json::{Value, json};

const TABLE: &str = include_str!("../../../../tests/fixtures/map-wire-cases.json");

/// Bytes 6 to 9 of a reply: the layout's own duration, the one field that differs run to run.
const DURATION: std::ops::Range<usize> = 6..10;

fn run(args: &[&str], input: &[u8]) -> Output {
    let mut child = Command::new(env!("CARGO_BIN_EXE_site-data"))
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child.stdin.take().unwrap().write_all(input).unwrap();
    child.wait_with_output().unwrap()
}

/// A layout request as the program takes it: its length, then its bytes.
fn framed(request: &[u8]) -> Vec<u8> {
    let length = u32::try_from(request.len()).unwrap();
    [&length.to_le_bytes(), request].concat()
}

/// A caller's side that stays open after `left`, as a stream whose end never reaches the program:
/// a read past the last byte would wait forever, and fails here instead.
struct NeverEnding<'a> {
    left: &'a [u8],
}

impl Read for NeverEnding<'_> {
    fn read(&mut self, into: &mut [u8]) -> std::io::Result<usize> {
        if self.left.is_empty() && !into.is_empty() {
            return Err(std::io::Error::other("read past the request"));
        }
        self.left.read(into)
    }
}

fn unhex(text: &str) -> Vec<u8> {
    (0..text.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(&text[at..at + 2], 16).unwrap())
        .collect()
}

fn without_duration(mut reply: Vec<u8>) -> Vec<u8> {
    reply[DURATION].fill(0);
    reply
}

fn table() -> Value {
    serde_json::from_str(TABLE).unwrap()
}

#[test]
fn layout_answers_every_request_case_with_its_reply_and_seeded_with_its_seeded_reply() {
    let table = table();
    let cases = table["requests"].as_array().unwrap();
    assert!(!cases.is_empty());
    let carried = cases
        .iter()
        .filter(|case| case["request"]["held"].is_null());
    for case in carried {
        let name = case["name"].as_str().unwrap();
        let request = unhex(case["hex"].as_str().unwrap());
        for (args, which) in [
            (&["layout"][..], "reply"),
            (&["layout", "--seeded"][..], "seededReply"),
        ] {
            if case[which].is_null() {
                continue;
            }
            let output = run(args, &framed(&request));
            assert!(
                output.status.success(),
                "{name} {args:?}: {}",
                String::from_utf8_lossy(&output.stderr)
            );
            assert_eq!(
                without_duration(output.stdout),
                unhex(case[which]["hex"].as_str().unwrap()),
                "{name} {args:?}"
            );
        }
    }
}

#[test]
fn a_malformed_request_is_refused_with_status_one_and_a_reason() {
    let table = table();
    let case = &table["malformedRequests"][0];
    let output = run(&["layout"], &framed(&unhex(case["hex"].as_str().unwrap())));
    assert_eq!(output.status.code(), Some(1));
    assert!(output.stdout.is_empty());
    let reason = String::from_utf8_lossy(&output.stderr);
    assert!(
        reason.contains(case["reason"].as_str().unwrap()),
        "{reason}"
    );
}

#[test]
fn a_request_is_answered_without_waiting_for_the_end_of_its_stream() {
    let table = table();
    let request = framed(&unhex(table["requests"][0]["hex"].as_str().unwrap()));
    for args in [&["layout"][..], &["layout", "--seeded"][..]] {
        let args: Vec<String> = args.iter().map(|arg| (*arg).to_owned()).collect();
        let (mut reply, mut errors) = (Vec::new(), Vec::new());
        let mut input = NeverEnding { left: &request };
        let exit = site_data::run(&args, &mut input, &mut reply, &mut errors);
        let said = String::from_utf8_lossy(&errors);
        assert_eq!(exit, site_data::Exit::Answered, "{args:?}: {said}");
        assert!(!reply.is_empty(), "{args:?}");
    }
}

#[test]
fn a_request_shorter_than_its_length_is_refused() {
    let output = run(&["layout"], &framed(&[1, 2, 3])[..6]);
    assert_eq!(output.status.code(), Some(1));
    assert!(output.stdout.is_empty());
    let reason = String::from_utf8_lossy(&output.stderr);
    assert!(reason.contains("could not read the request"), "{reason}");
}

#[test]
fn a_request_past_the_size_cap_is_refused_unread() {
    let length = u32::try_from(LAYOUT_REQUEST_BYTES_MAX + 1).unwrap();
    let output = run(&["layout"], &length.to_le_bytes());
    assert_eq!(output.status.code(), Some(1));
    assert!(output.stdout.is_empty());
    assert!(
        String::from_utf8_lossy(&output.stderr).contains("larger than"),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
}

#[test]
fn a_wrong_command_line_prints_the_usage_with_status_two() {
    for args in [&[][..], &["layout", "--settled"][..], &["draw"][..]] {
        let output = run(args, b"");
        assert_eq!(output.status.code(), Some(2), "{args:?}");
        assert!(
            String::from_utf8_lossy(&output.stderr).starts_with("usage: site-data"),
            "{args:?}"
        );
    }
}

fn ask(command: &str, relative_path: &str, bytes: &[u8], anchor: Option<&str>) -> Value {
    let mut request = json!({
        "command": command,
        "relativePath": relative_path,
        "mtimeMs": 978_307_200_123_i64,
        "bytes": STANDARD.encode(bytes),
    });
    if let Some(anchor) = anchor {
        request["anchor"] = json!(anchor);
    }
    request
}

#[test]
fn serve_answers_each_command_with_the_reply_a_screen_gets() {
    let notes = b"# Fees\n\nCards settle on T+2.\nTransfers settle the same day.\n";
    let requests = [
        ask("read_source_units", "sources/notes.MD", notes, None),
        ask("read_source_passage", "sources/notes.MD", notes, Some("l3")),
    ];
    let input: String = requests.iter().map(|line| format!("{line}\n")).collect();
    let output = run(&["serve"], input.as_bytes());
    assert_eq!(output.status.code(), Some(0));
    let answers: Vec<Value> = output
        .stdout
        .lines()
        .map(|line| serde_json::from_str(&line.unwrap()).unwrap())
        .collect();
    assert_eq!(answers.len(), 2);
    for answer in &answers {
        assert_eq!(answer.as_object().unwrap().len(), 1, "{answer}");
        // `printf '# Fees\n\nCards settle on T+2.\nTransfers settle the same day.\n' | shasum -a 256`
        assert_eq!(
            answer["ok"]["sha256"],
            "af48913f7cc36994a47c9b1d1f4f7db8bf1a261d7f29c872f153b1dfcf2d95f7"
        );
        assert_eq!(answer["ok"]["mtimeMs"], 978_307_200_123_i64);
        assert_eq!(answer["ok"]["byteLength"], notes.len());
        assert_eq!(answer["ok"]["format"], "text");
    }
    assert_eq!(
        answers[0]["ok"]["units"][1],
        json!({ "anchor": "l3", "text": "Cards settle on T+2.", "kind": "line" })
    );
    assert_eq!(answers[1]["ok"]["state"], "resolved");
    assert_eq!(answers[1]["ok"]["cited"][0]["text"], "Cards settle on T+2.");
}

#[test]
fn serve_answers_the_map_analysis_record_with_the_state_the_app_reads() {
    let line = r#"{"v":1,"analysis":"a1","number":2,"session":"s1","origin":"press","startedAt":"2024-01-01T00:00:00.000Z","at":"2024-01-01T00:10:00.000Z","agent":"claude-code","abilities":{"total":40,"offMap":15},"concepts":{"added":3,"changed":1,"removed":0}}"#;
    let record = |bytes: &[u8]| json!({ "command": "read_map_analysis_record", "relativePath": ".ontology-atlas/map-analysis.jsonl", "mtimeMs": 1, "bytes": STANDARD.encode(bytes) });
    let input = format!(
        "{}\n{}\n",
        record(format!("{line}\n").as_bytes()),
        record(b"{\"v\":1,\n")
    );
    let output = run(&["serve"], input.as_bytes());
    assert_eq!(output.status.code(), Some(0));
    let answers: Vec<Value> = output
        .stdout
        .lines()
        .map(|line| serde_json::from_str(&line.unwrap()).unwrap())
        .collect();
    assert_eq!(answers.len(), 2);
    assert_eq!(answers[0]["ok"]["kind"], "read");
    assert!(answers[0]["ok"]["readAtMs"].as_i64().unwrap() > 0);
    assert_eq!(
        answers[0]["ok"]["analyses"],
        json!([{
            "id": "a1",
            "number": 2,
            "origin": "press",
            "startedAt": "2024-01-01T00:00:00.000Z",
            "at": "2024-01-01T00:10:00.000Z",
            "agent": "claude-code",
            "sourceCommit": null,
            "sourceDirty": null,
            "abilities": { "total": 40, "offMap": 15 },
            "share": { "mapped": 25, "total": 40, "percent": 63 },
            "areas": null,
            "concepts": { "added": 3, "changed": 1, "removed": 0 },
            "sessions": 1
        }])
    );
    assert_eq!(answers[1], json!({ "ok": { "kind": "unreadable" } }));
}

#[test]
fn serve_answers_the_activity_log_as_the_app_tells_it() {
    let log = b"{\"v\":1,\"at\":\"2026-12-24T07:00:00Z\",\"summary\":\"add shop\"}\n{\"v\":2}\n";
    let asked = json!({ "command": "vault_activity_log", "relativePath": ".ontology-atlas/activity.jsonl", "mtimeMs": 1, "bytes": STANDARD.encode(log) });
    let output = run(&["serve"], format!("{asked}\n").as_bytes());
    let answer: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(
        answer,
        json!({ "ok": {
            "kind": "read",
            "entries": [{ "at": "2026-12-24T07:00:00.000Z", "tool": "", "target": "", "summary": "add shop", "agent": null, "why": null }],
            "newer": 1,
            "damaged": 0,
        } })
    );
}

#[test]
fn serve_answers_the_sent_log_as_the_app_tells_it() {
    let log = b"{\"v\":1,\"at\":\"2026-12-24T07:00:00Z\",\"provider\":\"local\",\"scope\":{\"vaultChars\":7}}\n{\"v\":2}\n";
    let asked = json!({ "command": "vault_sent_log", "bytes": STANDARD.encode(log) });
    let output = run(&["serve"], format!("{asked}\n").as_bytes());
    let answer: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(answer["ok"]["rows"][0]["to"], "local");
    assert_eq!(answer["ok"]["total"], 1);
    assert_eq!(answer["ok"]["newer"], 1);
}

#[test]
fn serve_answers_the_three_records_the_page_writes_as_the_app_tells_them() {
    let newer = STANDARD.encode(b"{\"v\":2}\n");
    let asked: String = [
        "vault_rounds_ledger",
        "vault_finished_check",
        "vault_agent_heartbeat",
    ]
    .map(|command| json!({ "command": command, "bytes": newer }).to_string() + "\n")
    .concat();
    let output = run(&["serve"], asked.as_bytes());
    let answers: Vec<Value> = String::from_utf8(output.stdout)
        .unwrap()
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    assert_eq!(
        answers,
        [
            json!({ "ok": { "kind": "read", "passes": [], "mapChecks": [], "newer": 1, "damaged": 0 } }),
            json!({ "ok": { "kind": "newer" } }),
            json!({ "ok": { "kind": "newer" } }),
        ]
    );
}

#[test]
fn serve_answers_the_harness_scan_with_the_reply_the_app_sends() {
    let settings = json!({ "env": { "TOKEN": "sk-secret" }, "hooks": { "Stop": [{ "hooks": [{ "command": "bash .claude/hooks/a.sh" }] }] } });
    let ask = json!({
        "command": "scan_agent_files",
        "files": {
            "AGENTS.md": "# Guide\n",
            ".claude/settings.json": settings.to_string(),
            ".claude/rules/big.md": "x",
            "ontology/a.md": "",
            "src/a.ts": "",
        },
        "refused": { ".claude/rules/big.md": "harness-file-too-large" },
        "excludedFolder": "ontology",
    });
    let gone = json!({ "command": "scan_agent_files", "files": {}, "refused": { "": "harness-path-missing" }, "excludedFolder": null });
    let output = run(&["serve"], format!("{ask}\n{gone}\n").as_bytes());
    assert_eq!(output.status.code(), Some(0));
    let answers: Vec<Value> = output
        .stdout
        .lines()
        .map(|line| serde_json::from_str(&line.unwrap()).unwrap())
        .collect();
    let scan = &answers[0]["ok"]["scan"];
    assert_eq!(scan["files"][0]["path"], "AGENTS.md");
    assert!(!scan.to_string().contains("sk-secret"));
    assert_eq!(scan["hookGroups"][0]["hooks"][0]["status"], "missing");
    assert_eq!(scan["topLevelFolders"], json!(["src"]));
    assert_eq!(
        scan["skipped"],
        json!([{ "path": ".claude/rules/big.md", "reason": "too-large" }])
    );
    assert_eq!(
        answers[0]["ok"]["progress"][0],
        json!({ "stage": "roots", "done": 1, "total": 13 })
    );
    assert_eq!(answers[1], json!({ "error": "harness-source-missing" }));
}

#[test]
fn serve_answers_harness_experiments_with_the_reply_the_app_sends() {
    let record = "---\ntitle: Round 1\ndoc_type: experiment\ndate: 2026-12-19\nverdict: rejected\n---\nFollow-up (2026-12-20): see [b](2026-12-20-b.md).\n";
    let files = json!({
        "docs/experiments/2026-12-19-a.md": record,
        "docs/experiments/2026-12-20-b.md": "---\ndoc_type: experiment\n---\nB\n",
        "docs/experiments/README.md": "---\ndoc_type: experiment\ndate: 2026-01-01\n---\nPLANTED\n",
        "docs/experiments/2026-12-18-note.md": "---\ntitle: note\n---\nPLANTED\n",
    });
    let list = json!({ "command": "read_harness_experiments", "files": files });
    let text = json!({ "command": "read_harness_experiment_text", "files": files, "file": "2026-12-19-a.md" });
    let refused = json!({ "command": "read_harness_experiment_text", "files": files, "file": "2026-12-18-note.md" });
    let output = run(
        &["serve"],
        format!("{list}\n{text}\n{refused}\n").as_bytes(),
    );
    assert_eq!(output.status.code(), Some(0));
    let answers: Vec<Value> = output
        .stdout
        .lines()
        .map(|line| serde_json::from_str(&line.unwrap()).unwrap())
        .collect();
    let records = &answers[0]["ok"]["records"];
    assert_eq!(records[0]["file"], "2026-12-20-b.md");
    assert_eq!(records[1]["followedUp"], "2026-12-20");
    assert!(!answers[0].to_string().contains("PLANTED"));
    assert_eq!(
        answers[1]["ok"]["followUps"][0]["target"],
        "2026-12-20-b.md"
    );
    assert_eq!(
        answers[2],
        json!({ "error": "harness-experiment-not-a-record" })
    );
}

#[test]
fn serve_answers_a_refused_or_malformed_line_before_the_next_is_sent_and_stays() {
    let mut child = Command::new(env!("CARGO_BIN_EXE_site-data"))
        .arg("serve")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut requests = child.stdin.take().unwrap();
    let mut answers = BufReader::new(child.stdout.take().unwrap());
    let mut answer_to = |line: &[u8]| -> Value {
        requests.write_all(line).unwrap();
        requests.write_all(b"\n").unwrap();
        let mut answer = String::new();
        answers.read_line(&mut answer).unwrap();
        serde_json::from_str(&answer).unwrap()
    };
    let units = "read_source_units";
    let broken = ask(units, "sources/broken.docx", b"only its name", None);
    assert_eq!(
        answer_to(broken.to_string().as_bytes()),
        json!({ "error": "source-damaged: it is too short to be a ZIP file" })
    );
    let no_anchor = ask("read_source_passage", "sources/a.md", b"a", None);
    let unknown = ask("read_vault_text_file", "sources/a.md", b"a", None);
    let mut not_base64 = ask(units, "sources/a.md", b"a", None);
    not_base64["bytes"] = json!("#");
    for line in [
        b"".as_slice(),
        b"not JSON",
        b"\xff\xfe",
        b"[1]",
        no_anchor.to_string().as_bytes(),
        unknown.to_string().as_bytes(),
        not_base64.to_string().as_bytes(),
    ] {
        let answer = answer_to(line);
        let error = answer["error"].as_str().unwrap();
        assert!(error.starts_with("request-malformed: "), "{error}");
    }
    let read = answer_to(
        ask(units, "sources/a.md", b"a", None)
            .to_string()
            .as_bytes(),
    );
    assert_eq!(read["ok"]["units"][0]["text"], "a");
    drop(requests);
    assert_eq!(child.wait().unwrap().code(), Some(0));
}
