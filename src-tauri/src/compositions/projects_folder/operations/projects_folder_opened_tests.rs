use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use atlas_contract::Query;
use folder_projects::{Desk, Needs, Opened, OpenedSeen};
use serde_json::json;

use super::ProjectsFolderOpened;
use crate::app_shell::projects_folder::ProjectsFolder;
use crate::test_folder::TestFolder;
use crate::vault::{
    EnforcedScope, GrantedSource, GrantedVault, allow_chosen_projects, folder_to_look_through,
    may_open_project,
};

/// The app's own needs, with its records in `records`.
fn picking(records: &Path) -> ProjectsFolder {
    let desk = Desk::new(Needs {
        home: || None,
        may_open: may_open_project,
        allow: allow_chosen_projects,
        allow_as_one: |_| {},
        open: |_| None,
    });
    desk.keep_in(records);
    ProjectsFolder::new(desk, folder_to_look_through)
}

fn opened(desk: &Desk, after: u32) -> OpenedSeen {
    let asked = serde_json::from_value(json!({ "after": after })).unwrap();
    <Desk as atlas_contract::Answers<ProjectsFolderOpened>>::answer(desk, asked).unwrap()
}

fn settled(desk: &Desk) -> Opened {
    let began = Instant::now();
    loop {
        let now = opened(desk, 0).opened;
        if let Some(now) = now.filter(|now| !now.is_looking) {
            return now;
        }
        assert!(began.elapsed() < Duration::from_secs(20));
        std::thread::sleep(Duration::from_millis(5));
    }
}

fn wait_for_the_look(desk: &Desk) {
    let began = Instant::now();
    while !desk.seen(0).is_over {
        assert!(began.elapsed() < Duration::from_secs(20));
        std::thread::sleep(Duration::from_millis(5));
    }
}

/// `dev` with three projects, and a folder for the records.
fn three_projects() -> (TestFolder, PathBuf, PathBuf) {
    let folder = TestFolder::canonical("projects-folder-opened");
    for project in ["shop", "blog", "tool"] {
        let git = folder.join("dev").join(project).join(".git");
        std::fs::create_dir_all(&git).unwrap();
        std::fs::write(git.join("HEAD"), "ref: refs/heads/main\n").unwrap();
        std::fs::write(git.join("../notes.md"), "quillwort").unwrap();
    }
    let (dev, records) = (folder.join("dev"), folder.join("records"));
    std::fs::create_dir_all(&records).unwrap();
    (folder, dev, records)
}

fn path_of(dev: &Path, name: &str) -> String {
    dev.join(name).to_string_lossy().into_owned()
}

#[test]
fn projects_folder_opened_answers_what_it_is_asked() {
    let (_folder, dev, records) = three_projects();
    let _scope = EnforcedScope::granting(&[]);
    let picking = picking(&records);
    let asked: <ProjectsFolderOpened as Query>::Input =
        serde_json::from_value(json!({ "after": 0 })).unwrap();
    assert_eq!(asked.after, 0);
    assert_eq!(opened(picking.desk(), 0).opened, None);
    picking.enter(&dev).unwrap();
    assert_eq!(opened(picking.desk(), 0).opened, None);
    wait_for_the_look(picking.desk());
    picking.desk().open(&[dev.join("shop")].into()).unwrap();
    let now = opened(picking.desk(), 0);
    let told = serde_json::to_value(&now).unwrap();
    assert_eq!(told["opened"]["projects"][0]["name"], "shop", "{told}");
    assert_eq!(opened(picking.desk(), now.number).opened, None);
}

#[test]
fn only_the_chosen_projects_are_granted_and_nothing_beside_or_above_them() {
    let (_folder, dev, records) = three_projects();
    let _scope = EnforcedScope::granting(&[]);
    let first = picking(&records);
    first.enter(&dev).unwrap();
    wait_for_the_look(first.desk());
    let two = [path_of(&dev, "shop"), path_of(&dev, "blog")];
    first
        .desk()
        .open(&two.iter().map(PathBuf::from).collect())
        .unwrap();
    for path in &two {
        assert!(GrantedVault::named(path).is_ok(), "{path}");
    }
    for path in [path_of(&dev, "tool"), dev.to_string_lossy().into_owned()] {
        assert!(GrantedVault::named(&path).is_err(), "{path}");
        assert!(GrantedSource::named(&path).is_err(), "{path}");
    }

    // The next Atlas opens the same by the same pick, and asks nothing.
    let next = picking(&records);
    let picked = next.enter(&dev).unwrap();
    assert_eq!(opened(next.desk(), 0).opened.unwrap().folder, picked);
    let now = settled(next.desk());
    let names: Vec<&str> = now.projects.iter().map(|one| one.name.as_str()).collect();
    assert_eq!(names, ["blog", "shop"]);
    assert!(now.is_kept && now.new.is_empty());
}

#[cfg(unix)]
#[test]
fn a_link_that_took_the_place_of_a_project_is_not_opened() {
    let (folder, dev, records) = three_projects();
    let _scope = EnforcedScope::granting(&[]);
    let first = picking(&records);
    first.enter(&dev).unwrap();
    wait_for_the_look(first.desk());
    let two = [path_of(&dev, "shop"), path_of(&dev, "blog")];
    first
        .desk()
        .open(&two.iter().map(PathBuf::from).collect())
        .unwrap();
    let elsewhere = folder.join("elsewhere");
    std::fs::create_dir_all(&elsewhere).unwrap();
    std::fs::remove_dir_all(dev.join("shop")).unwrap();
    std::os::unix::fs::symlink(&elsewhere, dev.join("shop")).unwrap();
    let next = picking(&records);
    next.enter(&dev).unwrap();
    let now = settled(next.desk());
    let shop = now.projects.iter().find(|one| one.name == "shop");
    assert!(shop.is_some_and(|one| one.is_gone), "{now:?}");
    assert!(GrantedVault::named(&elsewhere.to_string_lossy()).is_err());
}
