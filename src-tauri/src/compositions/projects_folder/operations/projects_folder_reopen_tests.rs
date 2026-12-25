use std::path::Path;
use std::time::{Duration, Instant};

use atlas_contract::Gives;
use folder_projects::{Desk, OpenedSeen};
use serde_json::json;

use super::super::projects_folder_change::tests::{needs, projects_in};
use super::ProjectsFolderReopen;
use crate::test_folder::TestFolder;

fn after_reopening(desk: &Desk, in_front: &Path) -> OpenedSeen {
    let before = desk.opened(0).number;
    let input = serde_json::from_value(json!({ "inFront": in_front })).unwrap();
    assert_eq!(Gives::<ProjectsFolderReopen>::give(desk, input), Ok(()));
    let began = Instant::now();
    while desk.opened(before).number == before {
        assert!(began.elapsed() < Duration::from_secs(20));
        std::thread::sleep(Duration::from_millis(5));
    }
    desk.opened(before)
}

#[test]
fn projects_folder_reopen_opens_what_was_chosen_with_the_one_in_front_and_nothing_for_any_other() {
    let folder = TestFolder::canonical("projects-folder-reopen");
    let (desk, dev) = projects_in(&folder);
    let (shop, blog) = (dev.join("shop"), dev.join("blog"));
    assert_eq!(after_reopening(&desk, &shop).opened, None, "not chosen yet");
    desk.open(&[shop.clone()].into()).unwrap();
    for in_front in [shop.clone(), shop.join("atlas")] {
        let again = after_reopening(&desk, &in_front).opened.unwrap();
        assert_eq!(again.projects.len(), 1);
    }
    // One that was left out, the folder of them all, and a name that only begins alike.
    let alike = dev.join("shop-2");
    for not_chosen in [blog, dev, alike] {
        let next = Desk::new(needs());
        next.keep_in(&folder.join("records"));
        assert_eq!(after_reopening(&next, &not_chosen).opened, None);
    }
}
