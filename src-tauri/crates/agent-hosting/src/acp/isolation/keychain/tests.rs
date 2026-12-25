//! That a test's keychain commands reach a stand-in, and which items are asked for. What other source
//! spells the program is the app's `keychain_scan.rs`.

use std::path::Path;

/// The verbs the program takes, pinned once: the isolation tests read theirs from the same
/// constants, so a typo in one would otherwise pass. In pieces, like `PROGRAM`.
#[cfg(target_os = "macos")]
#[test]
fn each_verb_is_the_one_the_program_takes() {
    assert_eq!(super::FIND_ITEM, concat!("find-generic", "-password"));
    assert_eq!(super::DELETE_ITEM, concat!("delete-generic", "-password"));
}

/// A test build's command runs the installed stand-in from the test's own folder, which logs
/// each call, and without one a program that finds no item; never the program by name.
#[cfg(target_os = "macos")]
#[test]
fn a_test_builds_keychain_command_runs_a_stand_in() {
    use super::test_support::KeychainStandIn;

    assert_eq!(super::keychain_command().get_program(), "/bin/sh");

    let stand_in = KeychainStandIn::install(&[]);
    let program = super::keychain_command().get_program().to_owned();
    assert!(
        Path::new(&program).starts_with(std::env::temp_dir()),
        "the stand-in runs from the test's folder: {program:?}"
    );
    drop(stand_in);
    assert_eq!(super::keychain_command().get_program(), "/bin/sh");

    let again = KeychainStandIn::install(&[(&["probe", "-s", "item"], "answer")]);
    let output = super::keychain_command()
        .args(["probe", "-s", "item"])
        .output()
        .expect("the stand-in runs");
    assert_eq!(String::from_utf8_lossy(&output.stdout), "answer");
    assert_eq!(again.calls(), [["probe", "-s", "item"]]);
}

/// A second stand-in over a live one would be cleared by the first one's drop and leave its
/// test asserting nothing, so it is refused.
#[cfg(target_os = "macos")]
#[test]
#[should_panic(expected = "already installed on this thread")]
fn a_second_stand_in_over_a_live_one_is_refused() {
    use super::test_support::KeychainStandIn;

    let _first = KeychainStandIn::install(&[]);
    let _second = KeychainStandIn::install(&[]);
}

/// The item is asked for and deleted by name, so a name that is off by one letter would leave the copy
/// where it is, or reach an item of the person's.
#[test]
fn the_item_of_a_folder_is_the_one_claude_code_makes() {
    assert_eq!(
        super::sign_in_items(Path::new("/Users/stark/.claude")),
        ["Claude Code-credentials-ce4c8c26"]
    );
    assert_eq!(
        super::sign_in_items(Path::new(
            "/Users/stark/Library/Application Support/dev.jinan.ontology-atlas/agent-config/claude-acp"
        )),
        ["Claude Code-credentials-85f2eaa5"]
    );
}

/// macOS may hand out a Korean home folder's name decomposed. Claude Code names the item after the
/// composed form, and the copy of an earlier Atlas stands under the other.
#[test]
fn a_decomposed_name_looks_for_the_composed_item_first() {
    let composed = "/Users/\u{D55C}/agent-config/claude-acp";
    let decomposed = "/Users/\u{1112}\u{1161}\u{11AB}/agent-config/claude-acp";
    let items = super::sign_in_items(Path::new(decomposed));
    assert_eq!(items.len(), 2);
    assert_eq!(items[..1], super::sign_in_items(Path::new(composed))[..]);
}
