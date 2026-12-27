//! Started for a hook, the program is the relay and nothing of the server: it answers no request.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    clippy::unwrap_used,
    reason = "it starts the program itself and looks at what that left on the disk"
)]

use std::io::Write as _;
use std::process::{Command, Stdio};

const PROGRAM: &str = env!("CARGO_BIN_EXE_ontology-atlas-mcp-rust");
const REQUEST: &[u8] = br#"{"jsonrpc":"2.0","id":1,"method":"tools/list"}"#;

fn told_by(arguments: &[&str]) -> (Option<i32>, String) {
    let mut relay = Command::new(PROGRAM)
        .args(arguments)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    // It may be over before it is told.
    let _ = relay.stdin.take().unwrap().write_all(REQUEST);
    let done = relay.wait_with_output().unwrap();
    (done.status.code(), String::from_utf8(done.stdout).unwrap())
}

#[test]
fn a_hook_without_an_atlas_ends_well_and_says_nothing_of_what_it_was_told() {
    let gone = tempfile::tempdir().unwrap();
    let folder = gone.path().to_str().unwrap();
    let told = told_by(&["--agent-hook", folder, "says"]);
    assert_eq!(told, (Some(0), String::new()));
    let noted = std::fs::read_to_string(gone.path().join(hook_relay::NOT_HEARD)).unwrap();
    assert_eq!(noted.lines().count(), 1);
    assert_eq!(std::fs::read_dir(gone.path()).unwrap().count(), 1);
}
