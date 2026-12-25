//! One full answer of each Monitor read, as the page receives it, is a file beside the crate that
//! answers it. The same files are compared with typed constants in
//! `src/shared/lib/work-status/monitor-contract.test.ts` and answer the browser specs, so a field changed
//! on one side alone turns a test red.

use std::fmt::Debug;

use serde::Serialize;
use serde_json::Value;

pub const NOW_MS: i64 = 1_766_400_000_000;

/// Words of the samples' names, paths and lines.
const PRIVATE: [&str; 6] = ["src", "notes", "chore", "feat", "vitest", "Sample"];

pub fn assert_answers_and_hides_names(sample: &str, answer: &(impl Serialize + Debug)) {
    assert_answers(sample, answer);
    let printed = format!("{answer:?}");
    for word in PRIVATE {
        assert!(!printed.contains(word), "{word} in {printed}");
    }
}

pub fn assert_answers(sample: &str, answer: &impl Serialize) {
    let sample: Value = serde_json::from_str(sample).expect("a sample is JSON");
    let answer = serde_json::to_value(answer).expect("an answer serializes");
    assert_eq!(answer, sample, "\n{answer:#}");
}
