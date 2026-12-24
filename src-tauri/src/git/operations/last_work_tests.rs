use std::time::Duration;

use atlas_contract::{Budget, Fetches};

use super::last_work::{LastWork, LastWorkInput};
use crate::git::reads::Reads;
use crate::vault::{AskedVault, EnforcedScope};

fn asked(folder: &std::path::Path) -> serde_json::Value {
    let input = LastWorkInput {
        vault_path: AskedVault::from(folder),
    };
    let answer = Fetches::<LastWork>::fetch(
        &Reads::default(),
        input,
        &Budget::of(Duration::from_secs(30)),
    );
    serde_json::to_value(answer.unwrap()).unwrap()
}

#[test]
fn last_work_tells_a_folder_without_history_from_one_that_is_not_open() {
    let folder = crate::test_folder::TestFolder::canonical("last-work-asked");
    let (open, other) = (folder.join("open"), folder.join("other"));
    std::fs::create_dir_all(&open).unwrap();
    std::fs::create_dir_all(&other).unwrap();
    let _scope = EnforcedScope::granting(std::slice::from_ref(&open));
    let unread = |why: &str| serde_json::json!({ "kind": "unread", "why": why });
    assert_eq!(asked(&open), unread("no-history"));
    assert_eq!(asked(&other), unread("unreadable"));
}
