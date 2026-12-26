use std::fs;
use std::process::{Command, Stdio};

use agent_programs::Codex;

use super::*;

/// What a person reads in Codex before they trust it. Each word that changes here asks all of them anew.
const AS_CODEX_SHOWS_IT: &str = include_str!("hook_as_codex_shows_it.txt");

fn shown(folder: &str) -> String {
    let hooks = hooks(&Codex, Path::new(folder), IsJudged::Yes).unwrap();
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
