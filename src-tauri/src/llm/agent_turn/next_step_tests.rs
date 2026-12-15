//! `next-steps.json`: every recorded next-step split, equal.

use super::golden_tests::{assert_all, assert_case, cases, departures, golden, text, utf16_text};
use super::next_step::split_next_step;
use super::ordered_json::Json;

#[test]
fn every_recorded_next_step_split_is_equal() {
    let all = departures();
    let cases = cases(&golden("next-steps.json"));
    let results: Vec<_> = cases
        .iter()
        .map(|case| {
            let split = split_next_step(&text(case, "text"));
            let computed = Json::object(vec![
                ("body", Json::str(&split.body)),
                (
                    "nextStep",
                    split.next_step.as_deref().map_or(Json::Null, utf16_text),
                ),
            ]);
            assert_case(&all, "next-steps.json", case, vec![("result", computed)])
        })
        .collect();
    assert!(cases.len() >= 13, "{} cases", cases.len());
    assert_all(results, cases.len());
}
