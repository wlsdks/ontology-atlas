use std::time::Duration;

use atlas_contract::{Budget, Fetches};

use super::super::projects_folder_change::tests::projects_in;
use super::{FolderChoice, ProjectsFolderChoices, ProjectsFolderChoicesInput};
use crate::test_folder::TestFolder;

#[test]
fn projects_folder_choices_tells_a_folder_with_the_projects_that_open_with_it_alone() {
    let folder = TestFolder::canonical("projects-folder-choices");
    let (desk, dev) = projects_in(&folder);
    let told = || {
        let budget = Budget::of(Duration::from_secs(5));
        let input = ProjectsFolderChoicesInput {};
        let asked = Fetches::<ProjectsFolderChoices>::fetch(&desk, input, &budget);
        asked.expect("no refusal").choices
    };
    assert_eq!(told(), []);
    let [blog, shop] = ["blog", "shop"].map(|name| dev.join(name));
    desk.open(&[&blog, &shop].into_iter().cloned().collect())
        .expect("opens");
    desk.set_open(&shop.to_string_lossy(), false)
        .expect("closes");
    assert_eq!(
        told(),
        [FolderChoice {
            folder: dev.to_string_lossy().into_owned(),
            open: vec![blog.to_string_lossy().into_owned()],
            moved: Vec::new(),
        }]
    );
}
