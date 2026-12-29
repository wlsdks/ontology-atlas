use std::fs;

use atlas_contract::{Budget, Fetch, Fetches};
use serde_json::{Value, json};

use super::{ProjectStart, ProjectStartInput};
use crate::compositions::new_tasks::operations::Desk;

pub(crate) fn told(desk: &Desk, folder: &str) -> Value {
    let input: ProjectStartInput =
        serde_json::from_value(json!({ "folder": desk.at(folder) })).unwrap();
    let budget = Budget::of(ProjectStart::DEADLINE);
    let answer = Fetches::<ProjectStart>::fetch(&desk.work, input, &budget);
    serde_json::to_value(answer.unwrap_or_else(|_| panic!("it was late"))).unwrap()
}

#[test]
fn project_start_tells_the_folder_its_branch_and_its_commands() {
    let desk = Desk::new();
    let package = r#"{ "scripts": { "test": "vitest" } }"#;
    fs::write(desk.at("shop/package.json"), package).unwrap();
    let project = &told(&desk, "shop")["project"];
    assert_eq!(project["branch"], "main");
    assert_eq!(
        project["commands"],
        json!([{ "line": "npm test", "text": "vitest" }])
    );
    assert_eq!(project["terminals"], json!([]));
    assert_eq!(project["isAccountUnknown"], false);
    assert_eq!(project["id"], told(&desk, "shop")["project"]["id"]);
}

#[test]
fn project_start_says_why_it_tells_nothing() {
    let desk = Desk::new();
    fs::create_dir(desk.at("not-granted")).unwrap();
    assert_eq!(told(&desk, "not-granted")["why"], "not-granted");
    assert_eq!(told(&desk, "nowhere")["why"], "folder-gone");
}
