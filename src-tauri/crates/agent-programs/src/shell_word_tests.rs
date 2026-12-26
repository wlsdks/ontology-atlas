#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests run a real shell in a throwaway home"
)]

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::process::Command;

use super::*;

const CLAUDE: ShellWord = ShellWord {
    command: "claude",
    folder_variable: "CLAUDE_CONFIG_DIR",
    other_settings: "*--setting*",
};

/// What `snippet` says of `claude` in a shell whose startup file holds `startup`, where the program is
/// `script`, or one that is no script.
fn judged(snippet: &str, shell: &str, startup: &str, script: Option<&str>) -> String {
    let home = tempfile::tempdir().unwrap();
    let program = home.path().join("claude");
    match script {
        Some(script) => fs::write(&program, script).unwrap(),
        None => drop(fs::copy("/bin/echo", &program).unwrap()),
    }
    fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).unwrap();
    for file in [".zshrc", ".bash_profile"] {
        let text = format!("PATH=$HOME:/usr/bin:/bin\n{startup}\n");
        fs::write(home.path().join(file), text).unwrap();
    }
    let told = Command::new(shell)
        .args(["-l", "-i", "-c", &format!("echo \"whose={snippet}\"")])
        .env_clear()
        .env("HOME", home.path())
        .output()
        .unwrap();
    let told = String::from_utf8(told.stdout).unwrap();
    let mut lines = told.lines();
    let whose = lines.find_map(|line| line.strip_prefix("whose="));
    whose.map_or_else(|| told.clone(), Into::into)
}

#[test]
fn only_a_claude_that_atlas_can_read_whole_is_claude_code_itself() {
    let cases = [
        ("claude", "", None),
        ("claude", "alias claude=claude", None),
        (
            "claude",
            "alias claude='claude --verbose --model opus'",
            None,
        ),
        (
            "claude",
            "claude() { command claude --verbose \"$@\"; }",
            None,
        ),
        ("claude", "", Some("#!/usr/bin/env node\nCLAUDE_CONFIG_DIR")),
        (
            "theirs",
            "alias claude='claude --settings /mine.json'",
            None,
        ),
        (
            "theirs",
            "alias claude='claude --setting-sources user'",
            None,
        ),
        (
            "theirs",
            "claude() { command claude --setting-sources user \"$@\"; }",
            None,
        ),
        ("theirs", "alias claude=$HOME/mine", None),
        ("theirs", "alias claude='KEY=1 claude'", None),
        ("theirs", "alias claude='claude; mine'", None),
        ("theirs", "alias claude='claude\nmine'", None),
        ("theirs", "claude() { $HOME/mine \"$@\"; }", None),
        ("theirs", "claude() { command claude \"$@\"; mine; }", None),
        ("theirs", "claude() { command claude \"$@\" | mine; }", None),
        ("theirs", "", Some("#!/bin/sh\nexec mine \"$@\"")),
        ("shell", "export CLAUDE_CONFIG_DIR=~/private", None),
        ("claude", "export CLAUDE_CONFIG_DIR=", None),
        (
            "shell",
            "alias claude='CLAUDE_CONFIG_DIR=~/private claude'",
            None,
        ),
        (
            "shell",
            "claude() { case $PWD in *shop*) CLAUDE_CONFIG_DIR=~/private command claude \"$@\" ;; *) command claude \"$@\" ;; esac; }",
            None,
        ),
        (
            "shell",
            "",
            Some("#!/bin/sh\nCLAUDE_CONFIG_DIR=/x exec mine \"$@\""),
        ),
        (
            "shell",
            "alias claude='claude --verbose'",
            Some("#!/bin/bash\nexport CLAUDE_CONFIG_DIR=/x\nexec mine"),
        ),
    ];
    for shell in ["/bin/zsh", "/bin/bash"] {
        for (opens, startup, script) in cases {
            let told = judged(&CLAUDE.whose(), shell, startup, script);
            assert_eq!(told, opens, "{shell} {startup} {script:?}");
        }
    }
}

#[test]
fn an_alias_says_nothing_of_the_program_on_the_search_path() {
    let alias = "alias claude='claude --settings /mine.json'";
    let cases = [
        ("claude", alias, None),
        ("claude", alias, Some("#!/usr/bin/env node\n")),
        ("theirs", "", Some("#!/bin/sh\nexec mine \"$@\"")),
    ];
    for shell in ["/bin/zsh", "/bin/bash"] {
        for (opens, startup, script) in cases {
            let told = judged(&CLAUDE.what_is_on_the_path(), shell, startup, script);
            assert_eq!(told, opens, "{shell} {startup} {script:?}");
        }
    }
}
