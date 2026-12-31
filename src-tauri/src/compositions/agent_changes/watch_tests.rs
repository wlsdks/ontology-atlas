//! A task's agent heard before each call, as the terminal host hears it.

use std::fs;
use std::sync::Arc;

use agent_steps::{Settings, StepDesk};
use agent_talk::RunsOn;
use agent_talk::program::ToolCall;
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
        wrote: None,
        mode: None,
        folder: None,
        server_from: None,
        is_of_the_run: false,
        by: agent_talk::program::By::default(),
    }
}

#[test]
fn nothing_is_held_back_and_every_write_is_of_its_request() {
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
    }));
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
