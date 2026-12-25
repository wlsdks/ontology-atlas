use std::path::Path;
use std::time::{Duration, Instant};

use atlas_contract::Gives;
use folder_projects::{Desk, Look};
use serde_json::json;

use super::super::projects_folder_change::tests::projects_in;
use super::ProjectsFolderChoose;
use crate::test_folder::TestFolder;

/// The names the look ends with, each with whether it is ticked.
fn told(desk: &Desk) -> Vec<(String, bool)> {
    let began = Instant::now();
    loop {
        let seen = desk.seen(0);
        if seen.is_over
            && let Some(Look::Several { found }) = seen.look
        {
            let told = found.projects.into_iter();
            let mut told: Vec<_> = told.map(|one| (one.name, one.is_ticked)).collect();
            told.sort();
            return told;
        }
        assert!(began.elapsed() < Duration::from_secs(20));
        std::thread::sleep(Duration::from_millis(5));
    }
}

fn choose(desk: &Desk) {
    let input = serde_json::from_value(json!({})).unwrap();
    assert_eq!(Gives::<ProjectsFolderChoose>::give(desk, input), Ok(()));
}

#[test]
fn projects_folder_choose_looks_through_the_open_folder_whichever_was_picked_last() {
    let folder = TestFolder::canonical("projects-folder-choose");
    let (desk, dev) = projects_in(&folder);
    desk.open(&[dev.join("shop")].into()).unwrap();
    for name in ["one", "two"] {
        let git = folder.join("other").join(name).join(".git");
        std::fs::create_dir_all(&git).unwrap();
        std::fs::write(git.join("HEAD"), "ref: refs/heads/main\n").unwrap();
    }
    let names = |told: &[(String, bool)]| -> Vec<String> {
        told.iter().map(|(name, _)| name.clone()).collect()
    };
    let other: &Path = &folder.join("other");
    desk.begin(other);
    assert_eq!(names(&told(&desk)), ["one", "two"]);
    choose(&desk);
    let ticks = [("blog".to_string(), false), ("shop".to_string(), true)];
    assert_eq!(told(&desk), ticks);
}
