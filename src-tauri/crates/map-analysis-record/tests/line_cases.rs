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

/// The table states the counts; `share_answers.rs` holds the share worked out of them.
fn without_shares(mut analyses: Value, case: &str) -> Value {
    for analysis in analyses.as_array_mut().unwrap() {
        let share = analysis.as_object_mut().unwrap().remove("share").unwrap();
        assert_eq!(share.is_null(), analysis["abilities"].is_null(), "{case}");
    }
    analyses
}

#[test]
fn every_case_reads_as_the_table_states() {
    let (now_ms, cases) = table();
    for case in cases {
        let name = case["name"].as_str().unwrap();
        let read = read_analyses(case["text"].as_str().unwrap(), now_ms);
        let analyses = without_shares(json!(read.analyses), name);
        let mut expected = case["expected"].clone();
        let newer = expected.as_object_mut().unwrap().remove("newer");
        assert_eq!(
            json!(read.newer),
            newer.unwrap_or_else(|| json!(0)),
            "{name}"
        );
        assert_eq!(
            json!({ "analyses": analyses, "broken": read.broken }),
            expected,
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
        let mut state = serde_json::to_value(MapAnalysisRecordState::from_text(
            Some(case["text"].as_str().unwrap()),
            now_ms,
        ))
        .unwrap();
        let analyses = &case["expected"]["analyses"];
        let newer = case["expected"]["newer"].as_u64().unwrap_or(0);
        let expected = if analyses.as_array().unwrap().is_empty() && newer == 0 {
            json!({ "kind": "unreadable" })
        } else {
            json!({ "kind": "read", "analyses": analyses, "newerLines": newer, "readAtMs": now_ms })
        };
        if let Some(analyses) = state.get_mut("analyses") {
            *analyses = without_shares(analyses.take(), name);
        }
        assert_eq!(state, expected, "{name}");
    }
}

#[test]
fn a_line_of_a_newer_atlas_is_counted_and_never_reads_as_damage() {
    let (now_ms, cases) = table();
    let own = cases[0]["text"].as_str().unwrap();
    let newer = include_str!("../../../tests/fixtures/format-plus-one/map-analysis.jsonl");
    let state = |text: &str| {
        serde_json::to_value(MapAnalysisRecordState::from_text(Some(text), now_ms)).unwrap()
    };

    let both = state(&format!("{newer}{own}{newer}{{\"v\":\n"));
    assert_eq!(both["analyses"].as_array().unwrap().len(), 1);
    assert_eq!(both["newerLines"], 2);
    assert_eq!(state(own)["newerLines"], 0);
    assert_eq!(
        state(newer),
        json!({ "kind": "read", "analyses": [], "newerLines": 1, "readAtMs": now_ms })
    );
}
