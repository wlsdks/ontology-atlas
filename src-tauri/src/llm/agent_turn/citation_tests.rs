//! `citations.json`: every recorded citation split, equal.

use super::citation::extract_citations;
use super::golden_tests::{assert_all, assert_case, cases, departures, golden, strings, text};
use super::ordered_json::Json;
use super::protocol::Grounding;

fn grounding_name(grounding: Grounding) -> &'static str {
    match grounding {
        Grounding::Grounded => "grounded",
        Grounding::Uncited => "uncited",
        Grounding::Unread => "unread",
    }
}

#[test]
fn every_recorded_citation_split_is_equal() {
    let all = departures();
    let cases = cases(&golden("citations.json"));
    let results: Vec<_> = cases
        .iter()
        .map(|case| {
            let read: Vec<String> = case
                .get("readSlugs")
                .and_then(Json::as_array)
                .unwrap()
                .iter()
                .map(|slug| slug.as_str().unwrap().to_string())
                .collect();
            let result = extract_citations(&text(case, "text"), &read);
            let paragraphs = result
                .paragraphs
                .iter()
                .map(|paragraph| {
                    Json::object(vec![
                        ("text", Json::str(&paragraph.text)),
                        ("citations", strings(&paragraph.citations)),
                    ])
                })
                .collect();
            let computed = Json::object(vec![
                ("paragraphs", Json::Array(paragraphs)),
                ("grounding", Json::str(grounding_name(result.grounding))),
                ("droppedCitations", strings(&result.dropped_citations)),
            ]);
            assert_case(&all, "citations.json", case, vec![("result", computed)])
        })
        .collect();
    assert!(cases.len() >= 16, "{} cases", cases.len());
    assert_all(results, cases.len());
}
