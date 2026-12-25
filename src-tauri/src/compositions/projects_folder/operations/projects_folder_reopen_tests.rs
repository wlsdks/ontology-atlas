use std::path::Path;
use std::time::{Duration, Instant};

use atlas_contract::Gives;
use folder_projects::{Desk, OpenedSeen};
use serde_json::json;

use super::super::projects_folder_change::tests::projects_in;
use super::ProjectsFolderReopen;
use crate::test_folder::TestFolder;

fn after_reopening(desk: &Desk, folder: &Path) -> OpenedSeen {
    let before = desk.opened(0).number;
    let input = serde_json::from_value(json!({ "folder": folder })).unwrap();
    assert_eq!(Gives::<ProjectsFolderReopen>::give(desk, input), Ok(()));
    let began = Instant::now();
    while desk.opened(before).number == before {
        assert!(began.elapsed() < Duration::from_secs(20));
        std::thread::sleep(Duration::from_millis(5));
    }
    desk.opened(before)
}

#[test]
fn projects_folder_reopen_opens_what_was_chosen_and_nothing_for_any_other_folder() {
    let folder = TestFolder::canonical("projects-folder-reopen");
    let (desk, dev) = projects_in(&folder);
    assert_eq!(after_reopening(&desk, &dev).opened, None, "not chosen yet");
    desk.open(&[dev.join("shop")].into()).unwrap();
    let again = after_reopening(&desk, &dev).opened.unwrap();
    assert_eq!(again.projects.len(), 1);
    let other = after_reopening(&desk, &folder.join("records")).opened;
    assert_eq!(other.unwrap().folder, again.folder);
}
