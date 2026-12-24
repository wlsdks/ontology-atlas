use std::time::Duration;

use atlas_contract::{Budget, Fetches};
use serde_json::{Value, json};

use super::gray_area_change::{GrayAreaChange, GrayAreaChangeInput};
use crate::gray_area::reads::Reads;
use crate::test_folder::TestFolder;

fn asked(vault_path: &str) -> Value {
    json!({
        "vaultPath": vault_path,
        "projectSlug": "shop",
        "path": "src/coupon.ts",
        "documentCommit": null,
        "documentDate": "2026-11-13T00:00:00+09:00",
    })
}

fn answer(input: Value) -> Value {
    let input: GrayAreaChangeInput = serde_json::from_value(input).expect("an input");
    let budget = Budget::of(Duration::from_mins(1));
    let read = Fetches::<GrayAreaChange>::fetch(&Reads, input, &budget);
    serde_json::to_value(read.ok().expect("this read has no failure of its own")).expect("a reply")
}

/// What the lines say is tested beside `read_change`. A folder with no connected code gives nothing
/// to read, which must never look like code without a change.
#[test]
fn a_change_nobody_could_read_is_withheld() {
    let folder = TestFolder::canonical("change-unread");
    let _scope = crate::vault::grants::EnforcedScope::as_the_app(&folder, &[]);
    let withheld = json!({"kind": "withheld"});
    assert_eq!(answer(asked(&folder.to_string_lossy())), withheld);
    assert_eq!(answer(asked("/never/granted")), withheld);
}

#[test]
fn a_text_longer_than_a_path_is_refused_as_it_is_read() {
    let read =
        |length| serde_json::from_value::<GrayAreaChangeInput>(asked(&"a".repeat(length))).is_ok();
    assert_eq!((read(4096), read(4097)), (true, false));
}
