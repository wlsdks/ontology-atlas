use std::time::{Duration, Instant};

use atlas_contract::Gives;
use folder_projects::{Desk, Look, Needs};

use super::{ProjectsFolderLookAgain, ProjectsFolderLookAgainInput};
use crate::test_folder::TestFolder;

fn to_the_end(desk: &Desk) -> Option<Look> {
    let began = Instant::now();
    while !desk.seen(0).is_over {
        assert!(began.elapsed() < Duration::from_secs(20));
        std::thread::sleep(Duration::from_millis(5));
    }
    desk.seen(0).look
}

#[test]
fn projects_folder_look_again_finds_what_came_since_and_does_nothing_without_a_pick() {
    let desk = Desk::new(Needs {
        home: || None,
        may_open: |_| true,
        allow: |_| {},
        allow_as_one: |_| {},
        open: |_| None,
    });
    let again = || Gives::<ProjectsFolderLookAgain>::give(&desk, ProjectsFolderLookAgainInput {});
    assert_eq!(again(), Ok(()));
    assert_eq!(desk.seen(0).number, 0);
    let folder = TestFolder::plain("projects-folder-again");
    std::fs::create_dir_all(folder.join("shop")).unwrap();
    desk.begin(&folder.join(""));
    let look = to_the_end(&desk);
    assert!(
        matches!(&look, Some(Look::Nothing { found }) if found.looked == 2),
        "{look:?}"
    );
    std::fs::create_dir_all(folder.join("shop/.git")).unwrap();
    std::fs::write(folder.join("shop/.git/HEAD"), "ref: refs/heads/main\n").unwrap();
    assert_eq!(again(), Ok(()));
    assert!(matches!(to_the_end(&desk), Some(Look::One { .. })));
}
