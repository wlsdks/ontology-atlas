use std::time::Duration;

use atlas_contract::{Budget, Fetches};

use super::{MergedCommits, MergedCommitsInput};
use crate::reads::Reads;
use granted_vault::EnforcedScope;

fn asked(folder: &std::path::Path) -> serde_json::Value {
    let input: MergedCommitsInput = serde_json::from_value(serde_json::json!({
        "vaultPath": folder, "merge": "a".repeat(40), "skip": 0,
    }))
    .unwrap();
    let answer = Fetches::<MergedCommits>::fetch(
        &Reads::default(),
        input,
        &Budget::of(Duration::from_secs(30)),
    );
    serde_json::to_value(answer.unwrap()).unwrap()
}

#[test]
fn merged_commits_tells_a_folder_without_history_from_one_that_is_not_open() {
    let folder = test_folder::TestFolder::canonical("merged-commits-asked");
    let (open, other) = (folder.join("open"), folder.join("other"));
    std::fs::create_dir_all(&open).unwrap();
    std::fs::create_dir_all(&other).unwrap();
    let _scope = EnforcedScope::granting(std::slice::from_ref(&open));
    let unread = |why: &str| serde_json::json!({ "kind": "unread", "why": why });
    assert_eq!(asked(&open), unread("no-history"));
    assert_eq!(asked(&other), unread("unreadable"));
}

#[test]
fn a_name_longer_than_any_commits_is_refused() {
    let input = serde_json::json!({ "vaultPath": "/x", "merge": "a".repeat(65), "skip": 0 });
    assert!(serde_json::from_value::<MergedCommitsInput>(input).is_err());
}
