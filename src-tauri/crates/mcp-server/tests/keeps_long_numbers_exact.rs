//! A whole number past 2^53 - 1 that an agent sends for a frontmatter key is refused, because the
//! note would hold another number; the same digits as text are kept.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests start the program and plant and read the files a write leaves"
)]

mod support;

use serde_json::{Value, json};
use support::vault::Vault;

const NOTES: &str = "---\nuid: 11111111-1111-4111-8111-111111111111\nslug: notes\nkind: document\ntitle: Notes\n---\n\nShort.\n";

fn start() -> Vault {
    Vault::start(&[("notes.md", NOTES)], &[])
}

fn patch(vault: &mut Vault, frontmatter: &Value) -> String {
    let mtime = vault.modified_ms("vault/notes.md");
    let sent = json!({"slug": "notes", "frontmatter": frontmatter, "expected_mtime": mtime});
    format!("{:?}", vault.call("patch_concept", &sent))
}

#[test]
fn a_whole_number_the_file_would_change_is_refused_wherever_it_lies() {
    let mut vault = start();
    for frontmatter in [
        json!({"ticket": 9_007_199_254_740_993_i64}),
        json!({"ticket": 12_345_678_901_234_567_891_u64}),
        json!({"ticket": -9_007_199_254_740_993_i64}),
        json!({"tickets": [1, 9_007_199_254_740_993_i64]}),
        json!({"ticket": {"id": 9_007_199_254_740_993_i64}}),
    ] {
        let answer = patch(&mut vault, &frontmatter);
        assert!(
            answer.contains("Send it as text"),
            "{frontmatter}: {answer}"
        );
    }
    let batch = json!({"patches": [{
        "slug": "notes",
        "frontmatter": {"ticket": 9_007_199_254_740_993_i64},
        "expected_mtime": vault.modified_ms("vault/notes.md"),
    }]});
    let answer = format!("{:?}", vault.call("patch_concept", &batch));
    assert!(answer.contains("Send it as text"), "{answer}");
    assert_eq!(vault.file("vault/notes.md").as_deref(), Some(NOTES));
}

#[test]
fn the_same_digits_as_text_and_every_exact_number_are_kept() {
    let mut vault = start();
    let answer = patch(
        &mut vault,
        &json!({"ticket": "12345678901234567891", "most": 9_007_199_254_740_991_i64, "share": 0.25}),
    );
    let note = vault.file("vault/notes.md").expect("the note");
    for kept in [
        "12345678901234567891",
        "most: 9007199254740991",
        "share: 0.25",
    ] {
        assert!(note.contains(kept), "{kept}: {answer}\n{note}");
    }
}
