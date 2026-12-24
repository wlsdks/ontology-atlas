//! From a session file to the field: which tracked files a planted session's steps light.

use std::path::Path;
use std::process::Command;
use std::time::Duration;

use atlas_contract::Budget;
use serde_json::json;

use super::super::super::{
    READER, Reader, end_steps, joined, known_hands, set_steps_read, targets, worktree_folders,
};
use super::{
    PID, SESSION_ID, SESSIONS, Scratch, folder_name, listed, now_ms, tool_result, tool_use,
    tool_use_id,
};
use crate::work_status::activity::read_activity;
use crate::work_status::field::{self, FieldLight};
use crate::work_status::step_trail;

fn git(folder: &Path, arguments: &[&str]) {
    let ended = Command::new("git")
        .args(["-c", "user.email=test@example.invalid"])
        .args(["-c", "user.name=atlas test", "-c", "commit.gpgsign=false"])
        .args(arguments)
        .current_dir(folder)
        .output()
        .expect("git runs");
    assert!(ended.status.success(), "git {arguments:?}");
}

/// Each lit file with who opened it and how many worktrees hold it uncommitted.
fn lit(lights: &[FieldLight]) -> Vec<(&str, Vec<u32>, usize)> {
    let mut lit: Vec<_> = lights
        .iter()
        .map(|light| {
            let hands = light.hands.iter().map(|hand| hand.hand.pid).collect();
            (light.path.as_str(), hands, light.uncommitted.len())
        })
        .collect();
    lit.sort_unstable();
    lit
}

/// Beside `cat a.ts`, three commands that open no listed file for certain: one outside every
/// worktree, one Git does not track, and one whose tracked path is masked as a secret.
#[test]
fn a_session_lights_the_tracked_file_it_opened_until_its_steps_are_let_go() {
    const MASKED: &str = "API_TOKEN=marker/c.ts";
    let scratch = Scratch::new("field-lights");
    let (main, csv) = (scratch.0.join("main"), scratch.0.join("csv"));
    let outside = scratch.0.join("outside/a.ts");
    for name in ["a.ts", "b.ts", MASKED] {
        scratch.write(&main.join(name), "one");
    }
    git(&main, &["init", "-q", "-b", "main"]);
    git(&main, &["add", "."]);
    git(&main, &["commit", "-qm", "base"]);
    git(&main, &["worktree", "add", "-q", "-b", "csv", "../csv"]);
    scratch.write(&main.join("b.ts"), "two");
    scratch.write(&csv.join("untracked.ts"), "new");
    scratch.write(&outside, "one");

    let now = now_ms();
    let commands = [
        "cat a.ts".to_string(),
        format!("cat {}", outside.display()),
        "cat untracked.ts".into(),
        format!("cat {MASKED}"),
    ];
    let records: String = commands
        .iter()
        .map(|command| {
            let input = json!({"command": command});
            let id = tool_use_id("Bash", &input);
            tool_use(&csv, now - 2000, "Bash", input) + &tool_result(&csv, now - 1000, &id, false)
        })
        .collect();
    let home = scratch.0.join("dot-claude");
    let project = home
        .join("projects")
        .join(folder_name(&csv.to_string_lossy()));
    scratch.write(&project.join(format!("{SESSION_ID}.jsonl")), &records);

    let worktrees = worktree_folders(&main);
    let listed = listed(&csv, SESSION_ID);
    let steps_read = || {
        let mut guard = READER.lock().expect("the reader");
        let reader = guard.insert(Reader::switched_on());
        reader.steps_for_ask(Some(&main));
        let joined = joined(&listed, &SESSIONS, &worktrees);
        let homes = [home.clone()];
        reader
            .follower
            .read(&targets(&joined), &homes, &worktrees, now);
        let hands = known_hands(&joined, &reader.follower);
        let steps: Vec<usize> = hands.iter().map(|hand| hand.steps.len()).collect();
        assert_eq!(steps, [commands.len()], "every command was read");
        step_trail::publish(&main, hands, now);
    };

    let unhurried = Budget::of(Duration::from_mins(1));
    read_activity(&main, "main", None, &unhurried)
        .expect("in time")
        .expect("the main checkout reads");
    let shown = field::read(&main, &["csv".into()], 932, 754, &unhurried)
        .expect("in time")
        .expect("the field reads");
    let lights = |since| {
        field::lights(&main, shown.generation, since, &unhurried)
            .expect("in time")
            .expect("the lights read")
    };
    let opened = ("a.ts", vec![PID], 0);
    let uncommitted = ("b.ts", vec![], 1);

    let let_go: [(&str, fn()); 2] = [
        ("the steps cleared", || assert!(end_steps())),
        ("the switch off", || set_steps_read(false)),
    ];
    for (how, let_go) in let_go {
        steps_read();
        let before = lights(None);
        assert_eq!(
            lit(&before.lights),
            [opened.clone(), uncommitted.clone()],
            "before {how}"
        );
        let_go();
        let after = lights(Some(before.serial));
        assert_eq!((after.whole, lit(&after.lights)), (false, vec![]), "{how}");
        assert_eq!(after.gone, ["a.ts"], "{how}");
        assert_eq!(
            lit(&lights(None).lights),
            std::slice::from_ref(&uncommitted),
            "{how}"
        );
    }
}
