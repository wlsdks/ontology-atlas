#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "it asks the plain Git"
)]

use std::process::Command;

use super::*;

#[test]
fn a_name_atlas_allows_is_one_git_takes_and_git_refuses_no_other_for_its_letters() {
    let long = "가".repeat(80);
    for good in [
        "기능/새 결제".replace(' ', "-").as_str(),
        "a",
        "@a",
        "feat/a.b",
        "a@",
        &long,
    ] {
        assert!(is_allowed(good), "{good}");
        let mut git = Command::new("git");
        machine_calls::no_console::hide_console(&mut git);
        git.args(["check-ref-format", "--branch", good]);
        let git = git.output().unwrap();
        assert!(git.status.success(), "{good}");
    }
    for bad in [
        "",
        "-",
        "-f",
        "--force",
        "@",
        "HEAD",
        "@{-1}",
        "main@{1}",
        "a..b",
        "a b",
        "가 나",
        "a\tb",
        "a\nb",
        "a\0b",
        "a~1",
        "a^",
        "a:b",
        "a?",
        "a*",
        "a[",
        "a\\b",
        "/a",
        "a/",
        "a//b",
        ".a",
        "a/.b",
        "a.lock",
        "a.lock/b",
        "a.",
        "a\u{202e}b",
        "a\u{200b}",
        &"0".repeat(40),
        &"가".repeat(81),
    ] {
        assert!(!is_allowed(bad), "{bad:?}");
    }
}
