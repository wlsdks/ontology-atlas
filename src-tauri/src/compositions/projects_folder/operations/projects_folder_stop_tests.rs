use std::time::{Duration, Instant};

use atlas_contract::Gives;
use folder_projects::{Desk, Needs};

use super::{ProjectsFolderStop, ProjectsFolderStopInput};
use crate::test_folder::TestFolder;

#[test]
fn projects_folder_stop_ends_a_look_and_is_no_harm_without_one() {
    let desk = Desk::new(Needs {
        home: || None,
        may_open: |_| true,
        allow: |_| {},
        allow_as_one: |_| {},
        open: |_| None,
    });
    let stop = || Gives::<ProjectsFolderStop>::give(&desk, ProjectsFolderStopInput {});
    assert_eq!(stop(), Ok(()));
    let folder = TestFolder::plain("projects-folder-stop");
    for index in 0..500 {
        std::fs::create_dir_all(folder.join(format!("{index}/a/b"))).unwrap();
    }
    desk.begin(&folder.join(""));
    assert_eq!(stop(), Ok(()));
    let began = Instant::now();
    while !desk.seen(0).is_over {
        assert!(began.elapsed() < Duration::from_secs(20));
        std::thread::sleep(Duration::from_millis(5));
    }
}
