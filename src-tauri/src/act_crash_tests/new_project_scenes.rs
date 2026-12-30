//! What cloning and making a project can change in a test, for the crash at each step.

use std::fs;
use std::path::PathBuf;

use act_door::{CatalogueBuilder, Door};
use git_history::NewProjects;
use serde_json::json;

use super::branch_scenes::git;
use super::{FOLDER, PROGRAMS, Scene};
use crate::test_folder::TestFolder;

const ADDRESS: &str = "git@origin.test:example/shop.git";

/// `act` in a folder that holds no project yet. The Git it runs knows a name for the commit, and finds
/// the repository of [`ADDRESS`] on this computer.
pub(super) fn new_project_scene(act: &str, door: Door) -> Scene {
    let folder = TestFolder::canonical("new-project-acts");
    let (origin, place) = (folder.join("origin"), folder.join("dev"));
    fs::create_dir(&place).unwrap();
    test_git_settings::repository(&origin, &test_git_settings::TESTER);
    git(&origin, &["commit", "-q", "--allow-empty", "-m", "first"]);
    let settings = folder.join("settings");
    let told = format!(
        "[user]\n\tname = A\n\temail = a@example.com\n[url \"{}\"]\n\tinsteadOf = {ADDRESS}\n",
        origin.display()
    );
    fs::write(&settings, told).unwrap();
    let programs = PathBuf::from(std::env::var_os(FOLDER).unwrap()).join(PROGRAMS);
    let search_path = std::env::var("PATH").unwrap();
    let real = search_path.split_once(':').unwrap().1;
    fs::create_dir(&programs).unwrap();
    let program = format!(
        "export GIT_CONFIG_GLOBAL='{}'\nPATH='{real}' exec git \"$@\"",
        settings.display()
    );
    test_git_settings::write_stand_in(&programs.join("git"), &program);

    let projects = NewProjects::default();
    assert!(projects.take_place(&place));
    let (made, mut input) = if act == "new_project_clone" {
        (place.join("shop"), json!({ "address": ADDRESS }))
    } else {
        (place.join("blog"), json!({ "name": "blog" }))
    };
    input["folder"] = json!(made);
    let mut catalogue = CatalogueBuilder::with_door(door);
    git_history::operations::register(&mut catalogue, &git_history::reads::Reads::beside(projects));
    Scene {
        catalogue,
        input,
        flips: made,
        keeps: Box::new(folder),
    }
}
