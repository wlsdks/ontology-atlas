use std::time::Duration;

use atlas_contract::{Budget, Fetches, Halt};
use serde_json::{Value, json};

use super::gray_area_change::{GrayAreaChange, GrayAreaChangeInput};
use crate::gray_area::reads::Reads;
use crate::test_folder::TestFolder;
use crate::vault::asked_vault::VaultRefused;

fn asked(vault_path: &str) -> Value {
    json!({
        "vaultPath": vault_path,
        "projectSlug": "shop",
        "path": "src/coupon.ts",
        "documentCommit": null,
        "documentDate": "2026-11-13T00:00:00+09:00",
    })
}

fn read(input: Value) -> Result<Value, Halt<VaultRefused>> {
    let input: GrayAreaChangeInput = serde_json::from_value(input).expect("an input");
    let budget = Budget::of(Duration::from_mins(1));
    Fetches::<GrayAreaChange>::fetch(&Reads, input, &budget)
        .map(|read| serde_json::to_value(read).expect("a reply"))
}

/// What the lines say is tested beside `read_change`. A folder with no connected code gives nothing
/// to read, which must never look like code without a change.
#[test]
fn a_change_nobody_could_read_is_withheld() {
    let folder = TestFolder::canonical("change-unread");
    let _scope = crate::vault::grants::EnforcedScope::as_the_app(&folder, &[]);
    let read = read(asked(&folder.to_string_lossy())).expect("a granted folder is answered");
    assert_eq!(read, json!({"kind": "withheld"}));
}

#[test]
fn a_folder_nobody_granted_is_refused_before_it_is_looked_at() {
    let folder = TestFolder::canonical("change-not-granted");
    let _scope = crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&folder));
    let refused = read(asked(&folder.join("..").to_string_lossy()));
    assert!(matches!(
        refused,
        Err(Halt::Refused(VaultRefused::NotGranted))
    ));
}

#[test]
fn a_text_longer_than_a_path_is_refused_as_it_is_read() {
    let read = |length| {
        let mut input = asked("/a/vault");
        input["path"] = json!("a".repeat(length));
        serde_json::from_value::<GrayAreaChangeInput>(input).is_ok()
    };
    assert_eq!((read(4096), read(4097)), (true, false));
}
