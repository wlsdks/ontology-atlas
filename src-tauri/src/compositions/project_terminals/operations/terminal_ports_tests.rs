use atlas_contract::{Budget, Fetch, Fetches};
use serde_json::json;

use super::{TerminalPorts, TerminalPortsInput};
use crate::compositions::new_tasks::operations::Desk;

/// That the ports of a program are read is tested in `machine-calls`.
#[test]
fn terminal_ports_are_none_of_a_terminal_that_is_gone() {
    let desk = Desk::new();
    let input: TerminalPortsInput =
        serde_json::from_value(json!({ "terminals": ["gone"] })).unwrap();
    let budget = Budget::of(TerminalPorts::DEADLINE);
    let answer = Fetches::<TerminalPorts>::fetch(&desk.work, input, &budget);
    let answer = answer.unwrap_or_else(|_| panic!("it was late"));
    assert_eq!(
        serde_json::to_value(answer).unwrap(),
        json!({ "ports": [] })
    );
}
