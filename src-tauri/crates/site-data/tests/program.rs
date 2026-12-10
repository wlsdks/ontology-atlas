//! The built program against the case table both wire codecs read
//! (`tests/fixtures/flat-layout-wire-cases.json`): `layout` answers each request with the table's
//! reply and `layout --seeded` with its seeded reply; a malformed or oversized request and a wrong
//! command line are refused with their exit status; `measure` answers JSON with widths.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test file: a bad case should fail the test loudly"
)]

use std::io::Write;
use std::process::{Command, Output, Stdio};

use map_layout::wire::LAYOUT_REQUEST_BYTES_MAX;
use serde_json::Value;

const TABLE: &str = include_str!("../../../../tests/fixtures/flat-layout-wire-cases.json");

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
    for case in cases {
        let name = case["name"].as_str().unwrap();
        let request = unhex(case["hex"].as_str().unwrap());
        for (args, which) in [
            (&["layout"][..], "reply"),
            (&["layout", "--seeded"][..], "seededReply"),
        ] {
            let output = run(args, &request);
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
    let output = run(&["layout"], &unhex(case["hex"].as_str().unwrap()));
    assert_eq!(output.status.code(), Some(1));
    assert!(output.stdout.is_empty());
    let reason = String::from_utf8_lossy(&output.stderr);
    assert!(
        reason.contains(case["reason"].as_str().unwrap()),
        "{reason}"
    );
}

#[test]
fn a_request_past_the_size_cap_is_refused_unread() {
    let output = run(&["layout"], &vec![1; LAYOUT_REQUEST_BYTES_MAX + 1]);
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
    for args in [
        &[][..],
        &["layout", "--settled"][..],
        &["measure"][..],
        &["draw"][..],
    ] {
        let output = run(args, b"");
        assert_eq!(output.status.code(), Some(2), "{args:?}");
        assert!(
            String::from_utf8_lossy(&output.stderr).starts_with("usage: site-data"),
            "{args:?}"
        );
    }
}

#[test]
fn measure_answers_a_json_question_with_one_width_per_text() {
    let font = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../../node_modules/pretendard/dist/public/variable/PretendardVariable.ttf"
    );
    let question = br#"{"texts": [{"text": "Orders", "weight": 650, "px": 15}, {"text": "", "weight": 400, "px": 12}]}"#;
    let output = run(&["measure", "--font", font], question);
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let answer: Value = serde_json::from_slice(&output.stdout).unwrap();
    let widths = answer["widths"].as_array().unwrap();
    assert_eq!(widths.len(), 2);
    assert!(widths[0].as_f64().unwrap() > 0.0);
    assert_eq!(widths[1].as_f64(), Some(0.0));

    let endless = run(
        &["measure", "--font", font],
        br#"{"texts": [{"text": "Orders", "weight": 650, "px": 1e308}]}"#,
    );
    assert_eq!(endless.status.code(), Some(1));
    assert!(endless.stdout.is_empty());

    let refused = run(&["measure", "--font", font], b"[1, 2]");
    assert_eq!(refused.status.code(), Some(1));
    let missing = run(&["measure", "--font", "no-such-font.ttf"], question);
    assert_eq!(missing.status.code(), Some(1));
}
