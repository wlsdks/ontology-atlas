use std::fs;

use atlas_contract::{Budget, Fetch, Fetches};
use serde_json::{Value, json};

use super::{NewTaskSettingsProjects, NewTaskSettingsProjectsInput};
use crate::compositions::new_tasks::operations::new_task_setting_keep::tests::{Desk, prefix};

fn told(desk: &Desk, folders: &[&str]) -> Value {
    let folders: Vec<_> = folders.iter().map(|name| desk.at(name)).collect();
    let input: NewTaskSettingsProjectsInput =
        serde_json::from_value(json!({ "repositoryPaths": folders })).unwrap();
    let budget = Budget::of(NewTaskSettingsProjects::DEADLINE);
    let answer = Fetches::<NewTaskSettingsProjects>::fetch(&desk.work, input, &budget);
    let answer = answer.unwrap_or_else(|_| panic!("it was late"));
    serde_json::to_value(answer).unwrap()["repositoryPaths"].take()
}

#[test]
fn new_task_settings_projects_names_those_asked_that_hold_a_value() {
    let desk = Desk::new();
    let all = ["other", "trees", "shop"];
    assert_eq!(told(&desk, &all), json!([]));
    desk.keep("shop", &prefix("fix/")).unwrap();
    assert_eq!(told(&desk, &all), json!([desk.at("shop")]));
    assert_eq!(told(&desk, &["other"]), json!([]), "no other is named");

    let file = desk.at("records/project-settings.json");
    let whole = fs::read_to_string(&file).unwrap();
    fs::write(&file, whole.replace("fix/", "a b")).unwrap();
    assert_eq!(
        told(&desk, &all),
        json!([desk.at("shop")]),
        "a damaged value"
    );
    fs::write(&file, whole.replace("branchPrefix", "ofANewerAtlas")).unwrap();
    assert_eq!(told(&desk, &all), json!([]), "no value of this Atlas");
    fs::write(&file, "{").unwrap();
    assert_eq!(told(&desk, &all), json!([]));
}

/// By the rule of `new_task_settings`: a folder the person did not open, and one whose `.git` only names
/// the repository of another, say nothing.
#[test]
fn new_task_settings_projects_tells_nothing_of_a_folder_it_may_not_be_asked_about() {
    let desk = Desk::new();
    desk.keep("shop", &prefix("fix/")).unwrap();
    fs::rename(desk.at("shop"), desk.at("not-granted")).unwrap();
    let file = desk.at("records/project-settings.json");
    let moved = fs::read_to_string(&file).unwrap();
    fs::write(&file, moved.replace("/shop/", "/not-granted/")).unwrap();
    let named = format!("gitdir: {}\n", desk.at("not-granted/.git").display());
    fs::write(desk.at("trees/.git"), named).unwrap();
    assert_eq!(told(&desk, &["not-granted", "trees"]), json!([]));
}

/// By hand: `cargo test -p ontology-atlas --lib twelve_projects -- --ignored --nocapture`.
#[test]
#[ignore = "it measures"]
fn twelve_projects_are_looked_up_in() {
    let desk = Desk::new();
    let names: Vec<_> = (0..12).map(|number| format!("p{number}")).collect();
    for name in &names {
        test_git_settings::repository(&desk.at(name), &test_git_settings::TESTER);
    }
    let names: Vec<_> = names.iter().map(String::as_str).collect();
    for with in [0, 1, 12] {
        for name in &names[..with] {
            desk.keep(name, &prefix("fix/")).unwrap();
        }
        let mut took: Vec<_> = (0..9)
            .map(|_| {
                let began = std::time::Instant::now();
                assert_eq!(told(&desk, &names).as_array().unwrap().len(), with);
                began.elapsed()
            })
            .collect();
        took.sort();
        println!(
            "{with} of 12 hold a value: median {:?}, most {:?}",
            took[4], took[8]
        );
    }
}
