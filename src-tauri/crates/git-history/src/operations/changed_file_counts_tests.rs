use std::time::Duration;

use atlas_contract::{Budget, Fetches};

use super::{ChangedFileCounts, ChangedFileCountsInput};
use crate::reads::Reads;
use granted_vault::EnforcedScope;

fn asked(folder: &std::path::Path) -> serde_json::Value {
    let input: ChangedFileCountsInput = serde_json::from_value(serde_json::json!({
        "vaultPath": folder, "commits": ["a".repeat(40)],
    }))
    .unwrap();
    let answer =
        Fetches::<ChangedFileCounts>::fetch(&Reads, input, &Budget::of(Duration::from_secs(30)));
    serde_json::to_value(answer.unwrap()).unwrap()
}

#[test]
fn changed_file_counts_tells_a_folder_without_history_from_one_that_is_not_open() {
    let folder = test_folder::TestFolder::canonical("changed-file-counts-asked");
    let (open, other) = (folder.join("open"), folder.join("other"));
    std::fs::create_dir_all(&open).unwrap();
    std::fs::create_dir_all(&other).unwrap();
    let _scope = EnforcedScope::granting(std::slice::from_ref(&open));
    let unread = |why: &str| serde_json::json!({ "kind": "unread", "why": why });
    assert_eq!(asked(&open), unread("no-history"));
    assert_eq!(asked(&other), unread("unreadable"));
}

#[test]
fn more_than_a_page_of_commits_is_refused() {
    let input = serde_json::json!({ "vaultPath": "/x", "commits": vec!["a".repeat(40); 201] });
    assert!(serde_json::from_value::<ChangedFileCountsInput>(input).is_err());
}
