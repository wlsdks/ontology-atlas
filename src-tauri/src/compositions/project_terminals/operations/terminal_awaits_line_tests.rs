use atlas_contract::{Budget, Fetch, Fetches};
use serde_json::json;

use super::{TerminalAwaitsLine, TerminalAwaitsLineInput};
use crate::compositions::new_tasks::operations::Desk;

/// That a shell which edits its line is told from a question is tested in `terminal-host`.
#[test]
fn terminal_awaits_line_says_no_of_a_terminal_that_is_gone() {
    let desk = Desk::new();
    let input: TerminalAwaitsLineInput =
        serde_json::from_value(json!({ "terminal": "gone" })).unwrap();
    let budget = Budget::of(TerminalAwaitsLine::DEADLINE);
    let answer = Fetches::<TerminalAwaitsLine>::fetch(&desk.work, input, &budget);
    let answer = answer.unwrap_or_else(|_| panic!("it was late"));
    assert_eq!(
        serde_json::to_value(answer).unwrap(),
        json!({ "awaits": false })
    );
}
