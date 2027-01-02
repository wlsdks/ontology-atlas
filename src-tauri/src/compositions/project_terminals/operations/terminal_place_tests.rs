use std::fs;

use atlas_contract::{Budget, Fetch, Fetches};
use serde_json::{Value, json};

use super::{TerminalPlace, TerminalPlaceInput};
use crate::compositions::new_tasks::operations::Desk;
use crate::compositions::project_terminals::operations::project_start::tests::told;

fn place(desk: &Desk, id: &Value) -> Value {
    let input: TerminalPlaceInput = serde_json::from_value(json!({ "id": id })).unwrap();
    let budget = Budget::of(TerminalPlace::DEADLINE);
    let answer = Fetches::<TerminalPlace>::fetch(&desk.work, input, &budget);
    serde_json::to_value(answer.unwrap_or_else(|_| panic!("it was late"))).unwrap()
}

#[test]
fn terminal_place_tells_what_stands_in_the_folder_now() {
    let desk = Desk::new();
    let id = &told(&desk, "shop")["project"]["id"];
    let package = r#"{ "scripts": { "test": "vitest" } }"#;
    fs::write(desk.at("shop/package.json"), package).unwrap();
    fs::write(desk.at("shop/.git/HEAD"), "ref: refs/heads/develop\n").unwrap();
    let commands = json!([{ "line": "npm test", "text": "vitest" }]);
    assert_eq!(
        place(&desk, id),
        json!({ "kind": "read", "branch": "develop", "commands": commands, "checks": commands })
    );
}

#[test]
fn terminal_place_tells_nothing_of_a_folder_it_does_not_know() {
    let desk = Desk::new();
    for id in ["shop", "6f1b0c86-6f0e-4c39-9a3f-0d1f0c1a2b3c"] {
        assert_eq!(place(&desk, &json!(id)), json!({ "kind": "unread" }));
    }
}
