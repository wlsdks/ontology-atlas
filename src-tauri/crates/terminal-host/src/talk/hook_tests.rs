use std::fs;
use std::io::Write as _;
use std::os::unix::net::UnixListener;
use std::process::{Command, Stdio};

use agent_programs::Codex;
use serde_json::json;

use super::*;
use crate::talk::desk::held_to::LIMIT;

/// What a person reads in Codex before they trust it. Each word that changes here asks all of them anew.
const AS_CODEX_SHOWS_IT: &str = include_str!("hook_as_codex_shows_it.txt");

fn shown(folder: &str) -> String {
    let hooks = hooks(&Codex, &Reporter::here(), Path::new(folder), IsJudged::Yes).unwrap();
    let mut alike: Vec<(String, Vec<&str>)> = Vec::new();
    for (event, entry) in &hooks {
        let hook = &entry[0]["hooks"][0];
        let text = format!(
            "{} s: {}",
            hook["timeout"],
            hook["command"].as_str().unwrap()
        );
        match alike.iter_mut().find(|(same, _)| *same == text) {
            Some((_, events)) => events.push(event),
            None => alike.push((text, vec![event])),
        }
    }
    let rows = alike.iter();
    let rows = rows.map(|(text, events)| format!("{}, {text}\n", events.join(", ")));
    rows.collect::<Vec<_>>().join("\n")
}

#[test]
fn a_person_trusts_a_text_that_no_run_changes_and_no_change_of_it_goes_unseen() {
    assert_eq!(shown("/one"), AS_CODEX_SHOWS_IT);
    assert_eq!(shown("/another"), AS_CODEX_SHOWS_IT);
}

#[test]
fn the_script_and_the_relay_look_for_one_mark_of_a_limit() {
    assert_eq!(LIMIT, hook_relay::LIMIT);
}

/// What the hook of a call says where Atlas does not answer.
fn unanswered(folder: &Path, report: &Value) -> String {
    unanswered_of(IsJudged::Yes, folder, report)
}

fn unanswered_of(judged: IsJudged, folder: &Path, report: &Value) -> String {
    let hooks = hooks(&Codex, &Reporter::here(), folder, judged).unwrap();
    let command = hooks["PreToolUse"][0]["hooks"][0]["command"].as_str();
    let mut hook = Command::new("/bin/sh")
        .args(["-c", command.unwrap()])
        .env("ATLAS_RUN_FOLDER", folder)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut input = hook.stdin.take().unwrap();
    input.write_all(report.to_string().as_bytes()).unwrap();
    drop(input);
    let done = hook.wait_with_output().unwrap();
    assert!(done.status.success());
    String::from_utf8(done.stdout).unwrap()
}

#[test]
fn a_call_that_codex_asks_nobody_about_is_refused_where_atlas_is_gone_or_hangs() {
    let gone = tempfile::tempdir().unwrap();
    let hangs = tempfile::tempdir().unwrap();
    let _silent = UnixListener::bind(hangs.path().join(SOCKET)).unwrap();
    let call = |mode: &str| {
        let text = "x".repeat(200_000);
        json!({ "tool_name": "mcp__atlas__delete_concept", "tool_input": { "slug": text },
            "permission_mode": mode, "tool_use_id": "a" })
    };
    for folder in [gone.path(), hangs.path()] {
        let refused = unanswered(folder, &call("bypassPermissions"));
        assert!(refused.contains("deny"), "{refused:?}");
        assert_eq!(
            unanswered(folder, &call("default")),
            "",
            "Codex asks itself"
        );
        fs::write(folder.join(LIMIT), "").unwrap();
        assert!(unanswered(folder, &call("default")).contains("deny"));
    }
}

#[test]
fn a_call_that_atlas_only_looks_at_goes_where_atlas_is_gone() {
    let gone = tempfile::tempdir().unwrap();
    let call = json!({ "tool_name": "Bash", "tool_input": { "command": "ls" },
        "permission_mode": "bypassPermissions", "tool_use_id": "a" });
    assert_eq!(unanswered_of(IsJudged::WaitsAlone, gone.path(), &call), "");
}

/// As where the variable of the folder did not come through: `cd` would stay where the agent works.
#[test]
fn a_hook_that_is_told_no_folder_writes_nothing_where_it_stands() {
    let work = tempfile::tempdir().unwrap();
    let ended = Command::new(SHELL)
        .args(["-fc", HOOK, "atlas", "", "says"])
        .current_dir(work.path())
        .stdin(Stdio::null())
        .output()
        .unwrap();
    assert!(ended.status.success() && ended.stdout.is_empty());
    assert_eq!(fs::read_dir(work.path()).unwrap().count(), 0);
}

#[test]
fn a_linux_without_zsh_reports_by_the_program_beside_the_app() {
    let relay = crate::terminals::tests::relay();
    let ours = || Ok(relay.clone());
    let there = Reporter::where_the_shell_is(Path::new("/bin/sh"), ours).unwrap();
    assert_eq!(there.program(), None);
    let gone = Reporter::where_the_shell_is(Path::new("/no/such/zsh"), ours);
    if cfg!(target_os = "macos") {
        assert_eq!(
            gone.err().map(|gone| gone.kind()),
            Some(io::ErrorKind::NotFound)
        );
        return;
    }
    assert_eq!(gone.unwrap().program(), relay.to_str());
    let nowhere = Reporter::where_the_shell_is(Path::new("/no/such/zsh"), || Ok("/no/such".into()));
    assert!(nowhere.is_err());
}
