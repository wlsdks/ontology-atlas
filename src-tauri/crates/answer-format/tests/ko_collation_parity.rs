//! The order of each language of the app beside a JavaScript runtime's: every neighbouring pair of
//! a recorded order compares, and its sort keys compare, as they did there
//! (`scripts/open-folder/write-collation-golden.mjs`).

#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    reason = "a test file: a fixture of another shape should fail loudly"
)]

use std::cmp::Ordering;

use answer_format::collation::{self, chinese, japanese, korean};

fn assert_recorded_order(
    recorded: &str,
    compare_text: fn(&str, &str) -> Ordering,
    sort_key: fn(&str) -> Vec<u8>,
) {
    let recorded: Vec<Vec<String>> = serde_json::from_str(recorded).unwrap();
    assert!(recorded.len() > 2_500);
    let differing: Vec<String> = recorded
        .windows(2)
        .filter_map(|pair| {
            let (left, right) = (pair[0].last()?, pair[1].last()?);
            let expected = if pair[1].len() == 2 {
                Ordering::Equal
            } else {
                Ordering::Less
            };
            let answered = (
                compare_text(left, right),
                sort_key(left).cmp(&sort_key(right)),
            );
            (answered != (expected, expected))
                .then(|| format!("{left:?} {right:?}: {answered:?}, recorded {expected:?}"))
        })
        .collect();
    assert!(
        differing.is_empty(),
        "{} of {} pairs differ:\n{}",
        differing.len(),
        recorded.len() - 1,
        differing[..differing.len().min(40)].join("\n")
    );
}

#[test]
fn every_recorded_korean_neighbour_keeps_its_order() {
    assert_recorded_order(
        include_str!("fixtures/order-ko.json"),
        korean::compare_text,
        korean::sort_key,
    );
}

#[test]
fn every_recorded_english_neighbour_keeps_its_order() {
    assert_recorded_order(
        include_str!("fixtures/order-en.json"),
        collation::compare_text,
        collation::sort_key,
    );
}

#[test]
fn every_recorded_japanese_neighbour_keeps_its_order() {
    assert_recorded_order(
        include_str!("fixtures/order-ja.json"),
        japanese::compare_text,
        japanese::sort_key,
    );
}

#[test]
fn every_recorded_chinese_neighbour_keeps_its_order() {
    assert_recorded_order(
        include_str!("fixtures/order-zh.json"),
        chinese::compare_text,
        chinese::sort_key,
    );
}
