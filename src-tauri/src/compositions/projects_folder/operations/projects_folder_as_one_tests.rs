use std::time::Duration;

use atlas_contract::{Budget, Fetches, Halt};
use folder_projects::NotOpened;

use super::super::projects_folder_change::tests::projects_in;
use super::{ProjectsFolderAsOne, ProjectsFolderAsOneInput};
use crate::test_folder::TestFolder;

#[test]
fn projects_folder_as_one_is_refused_for_a_folder_of_several() {
    let folder = TestFolder::canonical("projects-folder-as-one");
    let (desk, _) = projects_in(&folder);
    let budget = Budget::of(Duration::from_secs(5));
    let asked = Fetches::<ProjectsFolderAsOne>::fetch(&desk, ProjectsFolderAsOneInput {}, &budget);
    assert!(matches!(asked, Err(Halt::Refused(NotOpened::NotListed))));
}
