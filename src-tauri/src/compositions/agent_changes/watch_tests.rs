//! A task's agent heard before each call, as the terminal host hears it.

use std::fs;
use std::sync::Arc;
use std::time::{Duration, Instant};

use agent_steps::{Limits, Settings, StepDesk};
use agent_talk::program::ToolCall;
use agent_talk::{EndTells, RunsOn};
use serde_json::{Map, Value, json};
use started_work::WatchesCalls;
use terminal_host::{CallEnd, CallToJudge, Goes, MayWrite};
use uuid::Uuid;

use super::*;
use crate::test_folder::TestFolder;

fn input(of: Value) -> Map<String, Value> {
    let Value::Object(input) = of else {
        panic!("{of} is no object");
    };
    input
}

fn call<'a>(id: &'a str, tool: &'a str, input: &'a Map<String, Value>) -> CallToJudge<'a> {
    CallToJudge {
        id,
        tool,
        is_of_a_helper: false,
        input,
        server_from: None,
        mode: None,
        folder: None,
    }
}

fn ended(id: &str, tool: &str, input: &Map<String, Value>) -> ToolCall {
    ToolCall {
        id: id.into(),
        tool: tool.into(),
        input: input.clone(),
        returned: None,
        end_tells: EndTells::HowItWent,
        made_its_files: false,
        wrote: None,
        mode: None,
        folder: None,
        server_from: None,
        is_of_the_run: false,
        by: agent_talk::program::By::default(),
    }
}

/// It waits for the look, however long that takes.
fn held_key() -> AnswerKey {
    AnswerKey {
        pressed: SystemTime::now(),
        goes_at: Instant::now() + Duration::from_mins(1),
    }
}

/// A repository `shop`, and the desk of its steps.
fn shop() -> (TestFolder, Arc<StepDesk>) {
    let root = TestFolder::canonical("watched-task");
    let shop = root.join("shop");
    test_git_settings::repository(&shop, &test_git_settings::TESTER);
    fs::write(shop.join("a.md"), "a\n").unwrap();
    for args in [&["add", "."][..], &["commit", "-qm", "one"]] {
        let git = std::process::Command::new("git")
            .args(args)
            .current_dir(&shop)
            .status();
        assert!(git.unwrap().success());
    }
    let desk = Arc::new(StepDesk::new(Settings {
        folder: root.join("agent-steps"),
        indexes: root.join("indexes"),
        environment: || std::env::vars_os().collect(),
        is_withheld: crate::is_withheld,
        limits: Limits::default(),
    }));
    (root, desk)
}

#[test]
fn nothing_is_held_back_and_every_write_is_of_its_request() {
    let (root, desk) = shop();
    let shop = root.join("shop");
    let watch = WatchesTasks {
        desk: Arc::clone(&desk),
    };
    let judge = watch.of_task(Uuid::new_v4(), "claude", &shop);
    assert!(!judge.may_hold_back());
    let mut turns = judge.keeps_turns().unwrap();

    let read = input(json!({ "file_path": shop.join("a.md") }));
    let write = input(json!({ "file_path": shop.join("a.md"), "content": "b\n" }));
    let run = input(json!({ "command": "echo c > c.md" }));
    let judged = |id, tool, input| judge.judge(&call(id, tool, input), TurnLimit::Follows);
    let calls = [
        ("1", "Read", &read, "a.md", None),
        ("2", "Write", &write, "a.md", Some("b\n")),
        ("3", "Bash", &run, "c.md", Some("c\n")),
    ];
    let mut may_write = Vec::new();
    for (id, tool, input, file, leaves) in calls {
        turns.begin(&[], RunsOn::Nothing).unwrap();
        let judged = judged(id, tool, input);
        assert_eq!(judged.goes, Goes::AsTheProgramFinds, "{tool}");
        turns.before_a_write(id, &judged.may_write);
        may_write.push(judged.may_write);
        if let Some(text) = leaves {
            fs::write(shop.join(file), text).unwrap();
        }
        turns.ended(&ended(id, tool, input), CallEnd::Done);
        // The person's own, between two calls.
        fs::write(shop.join("mine.md"), id).unwrap();
    }
    assert_eq!(may_write[0], MayWrite::Nothing);
    assert!(matches!(&may_write[1], MayWrite::Files(files) if files.len() == 1));
    assert_eq!(may_write[2], MayWrite::WhatACommandChanges);
    turns.end();

    let steps = desk.steps(&shop.join(".git"));
    let files: Vec<Vec<&str>> = steps
        .iter()
        .map(|step| step.files.iter().map(|file| file.path.as_str()).collect())
        .collect();
    assert_eq!(files, [["a.md"], ["c.md"]]);
    assert_ne!(
        steps[0].of().unwrap().request,
        steps[1].of().unwrap().request
    );
}

#[test]
fn the_calls_of_codex_are_read_as_its_own_and_those_of_an_unknown_agent_as_nobodys() {
    let (root, desk) = shop();
    let shop = root.join("shop");
    let watch = WatchesTasks { desk };
    let may_write = |agent: &str, tool: &str, given: Value| {
        let judge = watch.of_task(Uuid::new_v4(), agent, &shop);
        let given = input(given);
        let judged = judge.judge(&call("1", tool, &given), TurnLimit::Follows);
        judged.may_write
    };
    let patch =
        json!({ "command": "*** Begin Patch\n*** Update File: a.md\n@@\n-a\n+b\n*** End Patch" });
    let write = json!({ "file_path": shop.join("a.md"), "content": "b\n" });
    let of_codex = may_write("codex", "apply_patch", patch.clone());
    assert!(
        matches!(&of_codex, MayWrite::Files(files) if files.len() == 1),
        "{of_codex:?}"
    );
    for (tool, input) in [("apply_patch", patch), ("Write", write)] {
        assert_eq!(may_write("made-up", tool, input), MayWrite::WhatNobodyTells);
    }
}

#[test]
fn what_the_person_writes_while_they_are_asked_is_never_the_agents() {
    let (root, desk) = shop();
    let shop = root.join("shop");
    let watch = WatchesTasks {
        desk: Arc::clone(&desk),
    };
    let judge = watch.of_task(Uuid::new_v4(), "claude", &shop);
    let mut turns = judge.keeps_turns().unwrap();
    let run = input(json!({ "command": "echo c > c.md" }));
    let may_write = judge.judge(&call("1", "Bash", &run), TurnLimit::Follows);
    turns.begin(&[], RunsOn::Nothing).unwrap();
    for id in ["1", "2", "x", "3"] {
        turns.before_a_write(id, &may_write.may_write);
        turns.asks(Some(id));
        fs::write(shop.join("mine.md"), id).unwrap();
        match id {
            "1" => turns.never_ran(id),
            "2" => {
                turns.goes_on(id);
                fs::write(shop.join("c.md"), "c\n").unwrap();
                turns.ended(&ended(id, "Bash", &run), CallEnd::Done);
            }
            // A key that answers nothing, a line by hand, and then the yes.
            "x" => {
                assert_eq!(turns.may_go_on(&[id], held_key()), Parted::InTime);
                fs::write(shop.join("mine.md"), "by hand").unwrap();
                assert_eq!(turns.may_go_on(&[id], held_key()), Parted::InTime);
                fs::write(shop.join("ours.md"), "c\n").unwrap();
                turns.ended(&ended(id, "Bash", &run), CallEnd::Done);
            }
            // Interrupted, and nobody says of what.
            _ => turns.end(),
        }
    }
    let steps = desk.steps(&shop.join(".git"));
    let files: Vec<&str> = steps
        .iter()
        .flat_map(|step| &step.files)
        .map(|file| &*file.path)
        .collect();
    assert_eq!(files, ["c.md", "ours.md"]);
}

#[test]
fn a_call_that_never_ends_makes_nothing_the_agents() {
    let (root, desk) = shop();
    let shop = root.join("shop");
    let watch = WatchesTasks {
        desk: Arc::clone(&desk),
    };
    let judge = watch.of_task(Uuid::new_v4(), "claude", &shop);
    let mut turns = judge.keeps_turns().unwrap();
    let run = input(json!({ "command": "echo c > c.md" }));
    let write = input(json!({ "file_path": shop.join("a.md"), "content": "b\n" }));
    let may_run = judge.judge(&call("1", "Bash", &run), TurnLimit::Follows);
    let may_write = judge.judge(&call("2", "Write", &write), TurnLimit::Follows);
    turns.begin(&[], RunsOn::Nothing).unwrap();
    // A rule of the person stops it, and Claude Code says nothing more of it.
    turns.hears(SystemTime::now());
    turns.before_a_write("stopped", &may_run.may_write);
    fs::write(shop.join("mine.md"), "mine\n").unwrap();
    turns.hears(SystemTime::now());
    turns.before_a_write("runs", &may_run.may_write);
    fs::write(shop.join("c.md"), "c\n").unwrap();
    turns.hears(SystemTime::now());
    turns.ended(&ended("runs", "Bash", &run), CallEnd::Done);
    // One that failed did not write what the person saved meanwhile.
    turns.hears(SystemTime::now());
    turns.before_a_write("fails", &may_write.may_write);
    fs::write(shop.join("a.md"), "by hand\n").unwrap();
    turns.hears(SystemTime::now());
    turns.ended(&ended("fails", "Write", &write), CallEnd::FailedOrStopped);
    turns.end();
    let steps = desk.steps(&shop.join(".git"));
    let files = steps.iter().flat_map(|step| &step.files);
    let files: Vec<&str> = files.map(|file| &*file.path).collect();
    let unsure = steps.iter().flat_map(|step| &step.untold.unsure);
    let unsure: Vec<&str> = unsure.map(String::as_str).collect();
    assert_eq!((files, unsure), (vec!["c.md"], vec!["mine.md", "a.md"]));
}
