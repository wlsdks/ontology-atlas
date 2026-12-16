//! The Korean order beside a JavaScript runtime's: every neighbouring pair of a recorded order
//! compares, and its sort keys compare, as they did there
//! (`scripts/open-folder/write-collation-golden.mjs`).

use std::cmp::Ordering;

use answer_format::collation::korean::{compare_text, sort_key};

#[test]
fn every_recorded_neighbour_keeps_its_order() {
    let recorded: Vec<Vec<String>> =
        serde_json::from_str(include_str!("fixtures/korean-order.json")).unwrap();
    assert!(recorded.len() > 4000);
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
