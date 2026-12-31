//! The rows between two texts that Git has not seen: what stands on the disk, and what is asked to
//! take its place.

use std::time::{Duration, Instant};

use similar::{Algorithm, ChangeTag, capture_diff_slices_deadline};

use crate::answer::{Change, Shows};
use crate::rows;
use crate::sides::Side;

/// After this the lines that are left count as changed, so more may be told to change and never less.
const LONGEST_LOOK: Duration = Duration::from_millis(400);

/// As the rows of a changed file. `None` where there is no line on either side.
#[must_use]
pub fn between(before: Vec<u8>, after: Vec<u8>) -> Option<Shows> {
    let (before, after) = (Side::of(before), Side::of(after));
    let old: Vec<&[u8]> = before.lines().collect();
    let new: Vec<&[u8]> = after.lines().collect();
    if old.is_empty() && new.is_empty() {
        return None;
    }
    let until = Instant::now() + LONGEST_LOOK;
    let runs = capture_diff_slices_deadline(Algorithm::Myers, &old, &new, Some(until));
    let changes: Vec<Change> = runs
        .iter()
        .flat_map(|run| run.iter_changes(&old, &new))
        .map(|line| match line.tag() {
            ChangeTag::Equal => Change::Same,
            ChangeTag::Delete => Change::Removed,
            ChangeTag::Insert => Change::Added,
        })
        .collect();
    rows::shown(&before, &after, &changes).ok()
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    fn told(before: &str, after: &str) -> Value {
        serde_json::to_value(between(before.into(), after.into())).unwrap()
    }

    /// Sign, both numbers and the text of each row.
    fn rows_of(told: &Value) -> Vec<String> {
        let row = |row: &Value| {
            let line = &row["line"];
            let sign = line["change"].as_str().map_or("gap", |change| &change[..1]);
            format!(
                "{sign} {} {} {}",
                line["before"], line["after"], line["text"]
            )
        };
        told["rows"].as_array().unwrap().iter().map(row).collect()
    }

    #[test]
    fn a_line_that_goes_stands_before_the_one_that_comes_with_the_numbers_of_both_files() {
        let told = told("a\nold\nz\n", "a\nnew\nmore\nz\n");
        assert_eq!(
            rows_of(&told),
            [
                "s 1 1 \"a\"",
                "r 2 null \"old\"",
                "a null 2 \"new\"",
                "a null 3 \"more\"",
                "s 3 4 \"z\"",
            ]
        );
        assert_eq!((&told["removed"], &told["added"]), (&json!(1), &json!(2)));
    }

    #[test]
    fn a_text_of_one_side_alone_and_an_end_that_differs_are_changes_and_no_text_is_none() {
        let gone = told("a\nb\n", "");
        assert_eq!((&gone["removed"], &gone["added"]), (&json!(2), &json!(0)));
        let end = told("a\n", "a");
        assert_eq!((&end["removed"], &end["added"]), (&json!(1), &json!(1)));
        let same = told("a\n", "a\n");
        assert_eq!((&same["removed"], &same["added"]), (&json!(0), &json!(0)));
        assert_eq!(told("", ""), Value::Null);
    }

    /// Two long texts with no line in common are the most there is to compare.
    #[test]
    fn long_texts_are_told_by_their_number_and_two_far_edits_keep_what_is_between() {
        let numbered = |word: &str| {
            (0..20_000)
                .map(|at| format!("{word} {at}\n"))
                .collect::<String>()
        };
        let all = told(&numbered("old"), &numbered("new"));
        assert_eq!(
            (&all["kind"], &all["changed"]),
            (&json!("too-many-lines"), &json!(40_000))
        );
        let text = numbered("line");
        let edited = text
            .replace("line 9\n", "")
            .replace("line 19990\n", "other\n");
        let far = told(&text, &edited);
        assert_eq!((&far["removed"], &far["added"]), (&json!(2), &json!(1)));
    }
}
