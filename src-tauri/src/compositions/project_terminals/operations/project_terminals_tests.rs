use atlas_contract::{Budget, Fetch, Fetches};
use serde_json::{Value, json};
use started_work::Size;

use super::{ProjectTerminals, ProjectTerminalsInput};
use crate::compositions::new_tasks::operations::Desk;
use crate::compositions::project_terminals::operations::project_start::tests::told;

fn running(desk: &Desk) -> Value {
    let budget = Budget::of(ProjectTerminals::DEADLINE);
    let input = ProjectTerminalsInput {};
    let answer = Fetches::<ProjectTerminals>::fetch(&desk.work, input, &budget);
    serde_json::to_value(answer.unwrap_or_else(|_| panic!("it was late"))).unwrap()
}

#[test]
fn project_terminals_names_the_programs_of_each() {
    let desk = Desk::new();
    assert_eq!(running(&desk), json!({ "terminals": [] }));
    let id = &told(&desk, "shop")["project"]["id"];
    let id = id.as_str().unwrap().parse().unwrap();
    let size = Size { cols: 80, rows: 24 };
    let terminal = desk.work.open_terminal(id, size).unwrap();
    let answer = &running(&desk)["terminals"][0];
    assert_eq!(answer["terminal"], json!(terminal));
    assert!(answer["programs"][0].is_u64(), "{answer}");
}
