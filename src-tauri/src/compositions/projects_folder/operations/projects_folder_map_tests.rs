use std::path::Path;
use std::time::Duration;

use atlas_contract::{Budget, Fetches, Halt};
use folder_projects::{Desk, NotOpened};
use serde_json::json;

use super::super::projects_folder_change::tests::projects_in;
use super::{ProjectMap, ProjectsFolderMap};
use crate::test_folder::TestFolder;
use crate::vault::EnforcedScope;

fn map_of(desk: &Desk, path: &Path) -> Result<ProjectMap, Halt<NotOpened>> {
    let asked = serde_json::from_value(json!({ "path": path })).unwrap();
    let budget = Budget::of(Duration::from_secs(5));
    Fetches::<ProjectsFolderMap>::fetch(desk, asked, &budget)
}

fn plant_a_map(project: &Path) {
    for (note, text) in [
        ("shop.md", "---\nkind: project\ntitle: Shop\n---\n"),
        ("domains/pay.md", "---\nkind: domain\ntitle: Pay\n---\n"),
        (
            "capabilities/refund.md",
            "---\nkind: capability\ntitle: Refund\ndomain: pay\n---\n",
        ),
    ] {
        let at = project.join("atlas").join(note);
        std::fs::create_dir_all(at.parent().unwrap()).unwrap();
        std::fs::write(at, text).unwrap();
    }
}

#[cfg(unix)]
#[test]
fn projects_folder_map_draws_no_other_project_that_a_link_leads_to() {
    use std::os::unix::fs::symlink;
    let folder = TestFolder::canonical("projects-folder-map-link");
    let (desk, dev) = projects_in(&folder);
    let (shop, blog) = (dev.join("shop"), dev.join("blog"));
    plant_a_map(&blog);
    let _scope = EnforcedScope::granting(&[shop.clone(), blog.clone()]);
    desk.open(&[shop.clone(), blog.clone()].into()).unwrap();

    symlink(blog.join("atlas"), shop.join("atlas")).unwrap();
    assert_ne!(
        map_of(&desk, &shop).ok().and_then(|one| one.small),
        map_of(&desk, &blog).unwrap().small
    );
    std::fs::remove_dir_all(&shop).unwrap();
    symlink(&blog, &shop).unwrap();
    assert!(matches!(
        map_of(&desk, &shop),
        Err(Halt::Refused(NotOpened::AllGone))
    ));
}

#[test]
fn projects_folder_map_draws_an_open_project_and_no_other() {
    let folder = TestFolder::canonical("projects-folder-map");
    let (desk, dev) = projects_in(&folder);
    let (shop, blog) = (dev.join("shop"), dev.join("blog"));
    plant_a_map(&shop);
    let _scope = EnforcedScope::granting(&[shop.clone(), blog.clone()]);

    // Shown in the window, and not opened yet.
    assert!(matches!(
        map_of(&desk, &shop),
        Err(Halt::Refused(NotOpened::NotListed))
    ));
    desk.open(&[shop.clone(), blog.clone()].into()).unwrap();
    let drawn = map_of(&desk, &shop).unwrap();
    let map = shop.join("atlas").to_string_lossy().into_owned();
    assert_eq!(drawn.map, Some(map));
    let small = drawn.small.unwrap();
    assert!(small.project.is_some());
    assert_eq!((small.domains.len(), small.capabilities.len()), (1, 1));

    let without = map_of(&desk, &blog).unwrap();
    assert_eq!((without.map, without.small), (None, None));
    // Neither a folder in a project nor the folder of them all is a project that is open.
    for path in [shop.join("atlas"), dev] {
        assert!(matches!(
            map_of(&desk, &path),
            Err(Halt::Refused(NotOpened::NotListed))
        ));
    }
    std::fs::remove_dir_all(&shop).unwrap();
    assert!(matches!(
        map_of(&desk, &shop),
        Err(Halt::Refused(NotOpened::AllGone))
    ));
}
