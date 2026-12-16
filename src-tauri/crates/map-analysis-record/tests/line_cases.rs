//! The case table of `.ontology-atlas/map-analysis.jsonl` (`tests/fixtures/map-analysis-line-cases.json`):
//! each case is a file's text and what it reads as when the clock reads `nowMs`. The server numbers
//! the next analysis and the app draws the map's chip from this one reader, so the table states
//! both what the chip shows and which analyses the server counts.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test file: a bad case should fail the test loudly"
)]

use map_analysis_record::{MapAnalysisRecordState, read_analyses};
use serde_json::{Value, json};

const TABLE: &str = include_str!("../../../../tests/fixtures/map-analysis-line-cases.json");

fn table() -> (i64, Vec<Value>) {
    let table: Value = serde_json::from_str(TABLE).unwrap();
    let now_ms = table["nowMs"].as_i64().unwrap();
    let cases = table["cases"].as_array().unwrap().clone();
    assert!(!cases.is_empty());
    (now_ms, cases)
}

#[test]
fn every_case_reads_as_the_table_states() {
    let (now_ms, cases) = table();
    for case in cases {
        let name = case["name"].as_str().unwrap();
        let read = read_analyses(case["text"].as_str().unwrap(), now_ms);
        assert_eq!(
            json!({ "analyses": read.analyses, "broken": read.broken }),
            case["expected"],
            "{name}"
        );
    }
}

#[test]
fn a_case_is_absent_without_a_file_unreadable_without_an_analysis_and_read_with_one() {
    let (now_ms, cases) = table();
    assert_eq!(
        MapAnalysisRecordState::from_text(None, now_ms),
        MapAnalysisRecordState::Absent
    );
    for case in cases {
        let name = case["name"].as_str().unwrap();
        let state = serde_json::to_value(MapAnalysisRecordState::from_text(
            Some(case["text"].as_str().unwrap()),
            now_ms,
        ))
        .unwrap();
        let analyses = &case["expected"]["analyses"];
        let expected = if analyses.as_array().unwrap().is_empty() {
            json!({ "kind": "unreadable" })
        } else {
            json!({ "kind": "read", "analyses": analyses, "readAtMs": now_ms })
        };
        assert_eq!(state, expected, "{name}");
    }
}
