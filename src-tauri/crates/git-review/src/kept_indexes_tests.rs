//! The kept indexes in the app: what goes as it starts, and which questions of a page are asked over one.
#![cfg(target_os = "macos")]

use std::fs;

use tauri::Manager;

use super::repository_changes::{changed_file_count, repository_changes};
use super::repository_files::Listing;
use git_calls::kept_indexes::{PageIndexes, sweep_kept_indexes};
use shown_changes::test_support::Scratch;

#[test]
fn what_a_killed_process_left_goes_as_the_app_starts() {
    const NO_PROCESS: &str = "2147483647";
    let app = tauri::test::mock_app();
    let cache = test_folder::TestFolder::new("cache");
    let left = cache.join("kept-indexes").join(NO_PROCESS);
    fs::create_dir_all(&left).expect("a folder");
    fs::write(left.join("0.index"), "names").expect("an index");
    app.manage(PageIndexes::inside(&cache));
    sweep_kept_indexes(app.handle());
    assert!(!left.exists(), "nobody asked anything yet");
}

#[test]
fn only_the_changed_files_a_page_shows_come_from_one() {
    let scratch = Scratch::new("kept-indexes");
    fs::write(scratch.work.join("one.md"), "another").expect("an edit");
    fs::write(scratch.work.join("two.md"), "two").expect("a new file");
    let cache = test_folder::TestFolder::new("cache");
    let of_this_process = cache
        .join("kept-indexes")
        .join(std::process::id().to_string());
    let shown = |indexes: &PageIndexes| {
        let changes = repository_changes(&scratch.vault(), indexes).expect("the changes");
        serde_json::json!(changes)["rows"].clone()
    };

    let none = PageIndexes::default();
    let rows = shown(&none);
    assert_eq!(rows.as_array().map(Vec::len), Some(2));
    assert_eq!(changed_file_count(&scratch.vault(), &none), Some(2));
    let asks: [fn(&str, &PageIndexes) -> bool; 2] = [
        |vault, indexes| repository_changes(vault, indexes).is_ok(),
        |vault, indexes| changed_file_count(vault, indexes).is_some(),
    ];
    for ask in asks {
        let indexes = PageIndexes::inside(&cache);
        assert_eq!(
            Listing::read(&scratch.work).expect("a listing").files.len(),
            2
        );
        assert!(!of_this_process.exists(), "a step that changes files");
        assert!(ask(&scratch.vault(), &indexes));
        let kept = fs::read_dir(&of_this_process).expect("the folder");
        assert_eq!(kept.count(), 1);
        assert_eq!(shown(&indexes), rows);
        assert_eq!(changed_file_count(&scratch.vault(), &indexes), Some(2));
        indexes.clear();
    }
}
