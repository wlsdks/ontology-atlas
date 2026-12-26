#![expect(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    reason = "a test fails by panicking"
)]

use std::fs;
use std::path::PathBuf;
use std::thread;
use std::time::Duration;

use serde_json::{Value, json};
use turn_engine::{Hears, TalkStanding, TalkView};

use super::tests::ends::{Telling, answered, asked};
use super::tests::panel::PanelDesk;
use super::tests::until;

/// Where the program of every stand-in is, as if Atlas had installed it.
fn installed_by_atlas() -> [PathBuf; 1] {
    ["/usr/bin".into()]
}

fn is_answered(view: &TalkView) -> bool {
    view.stands == TalkStanding::Answered
}

/// The terminal of a new conversation whose agent has answered.
fn at_rest(desk: &PanelDesk, asked: &Value) -> Value {
    let terminal = desk.opens(asked).unwrap()["terminal"].clone();
    desk.waits("an answer", &terminal, is_answered);
    let id = terminal.as_str().unwrap().to_owned();
    until("its rest", || {
        let rests = desk.reads.talks.begins_to_leave(&id);
        desk.reads.talks.stays(&id);
        rests
    });
    terminal
}

fn on_a_fix(desk: &PanelDesk) -> Value {
    let mut asked = desk.new_talk();
    asked["run"] = json!({ "kind": "on-a-fix", "fix": "f1" });
    asked["mode"] = json!("accepts-edits");
    asked
}

#[test]
fn an_idle_agent_on_the_program_atlas_installed_ends_before_that_is_deleted() {
    let desk = PanelDesk::new();
    let of_the_folder = at_rest(&desk, &desk.new_talk());
    let of_a_fix = at_rest(&desk, &on_a_fix(&desk));
    let hold = || {
        desk.reads
            .hold_agents_on(&desk.host, "claude", &installed_by_atlas())
    };

    let mut on_hold = hold().unwrap();
    assert!(on_hold.has_idle_agents());
    assert!(desk.runs(&of_the_folder) && desk.runs(&of_a_fix));
    let id = of_the_folder.as_str().unwrap();
    assert!(
        desk.reads.talks.begins_to_send(id).is_none(),
        "a message went to an agent that ends"
    );
    drop(on_hold);
    assert!(
        desk.reads.talks.begins_to_send(id).is_some(),
        "a removal that failed closed it"
    );

    on_hold = hold().unwrap();
    on_hold.end_idle_agents().unwrap();
    assert!(!desk.runs(&of_the_folder) && !desk.runs(&of_a_fix));
    assert!(!on_hold.has_idle_agents());
}

#[test]
fn a_started_task_ends_as_any_other_conversation_does() {
    let desk = Telling::new();
    desk.tells(&[asked("fix it"), answered("Fixed.")]);
    let terminal = desk.0.terminal();
    let hold = || {
        desk.0
            .reads
            .hold_agents_on(&desk.0.host, "claude", &installed_by_atlas())
    };
    until("its rest", || hold().is_ok());
    desk.tells(&[asked("and the rest")]);
    until("work", || {
        let folder = hold().err();
        folder.is_some_and(|folder| folder.ends_with("task"))
    });
    desk.tells(&[answered("Done.")]);
    until("its rest", || hold().is_ok());
    hold().unwrap().end_idle_agents().unwrap();
    assert!(desk.0.host.shell_of(&terminal).is_none());
}

#[test]
fn an_agent_that_works_waits_or_starts_refuses_and_none_ends() {
    let desk = PanelDesk::new();
    let idle = at_rest(&desk, &desk.new_talk());
    let hold = || {
        desk.reads
            .hold_agents_on(&desk.host, "claude", &installed_by_atlas())
    };
    let refuses = |why: &str| {
        assert_eq!(hold().err(), Some(desk.vault()), "{why}");
        assert!(desk.runs(&idle), "{why}");
        let its = desk.reads.talks.begins_to_send(idle.as_str().unwrap());
        assert!(
            its.is_some(),
            "an idle one takes no message after a refusal: {why}"
        );
    };
    let other = at_rest(&desk, &desk.new_talk());
    desk.reports(
        1,
        &[json!({ "hook_event_name": "UserPromptSubmit", "prompt": "more" })],
    );
    desk.waits("work", &other, |view| view.stands == TalkStanding::Works);
    refuses("works");
    desk.reports(1, &[json!({ "hook_event_name": "Stop", "last_assistant_message": "done", "background_tasks": [] })]);
    desk.waits("an answer", &other, is_answered);
    until("its rest", || hold().is_ok());

    desk.knows_the_folder(false);
    let asks = desk.opens(&desk.new_talk()).unwrap()["terminal"].clone();
    desk.seen(2);
    refuses("asks whether to trust the folder");
    desk.knows_the_folder(true);
    desk.waits("an answer", &asks, is_answered);
}

#[test]
fn an_agent_on_the_person_s_own_program_goes_on() {
    let desk = PanelDesk::new();
    let theirs = at_rest(&desk, &desk.new_talk());
    let hold = |command: &str, installed: &[PathBuf]| {
        let mut on_hold = desk
            .reads
            .hold_agents_on(&desk.host, command, installed)
            .unwrap();
        assert!(!on_hold.has_idle_agents(), "{command}");
        on_hold.end_idle_agents().unwrap();
        assert!(desk.runs(&theirs), "{command}");
    };
    let elsewhere = [desk.vault()];
    hold("claude", &elsewhere);
    hold("codex", &installed_by_atlas());
    desk.reports(
        0,
        &[json!({ "hook_event_name": "UserPromptSubmit", "prompt": "more" })],
    );
    desk.waits("work", &theirs, |view| view.stands == TalkStanding::Works);
    hold("claude", &elsewhere);
}

#[test]
fn an_agent_starts_only_once_the_removal_is_over() {
    let desk = PanelDesk::new();
    let on_hold = desk
        .reads
        .hold_agents_on(&desk.host, "claude", &installed_by_atlas())
        .unwrap();
    thread::scope(|scope| {
        let opens = scope.spawn(|| desk.opens(&desk.new_talk()).unwrap()["terminal"].clone());
        thread::sleep(Duration::from_millis(500));
        assert!(!opens.is_finished() && desk.host.list().unwrap().is_empty());
        drop(on_hold);
        let terminal = opens.join().unwrap();
        desk.waits("an answer", &terminal, is_answered);
    });
}

#[test]
fn an_agent_with_words_of_the_person_in_its_input_line_refuses() {
    let desk = PanelDesk::new();
    let home = desk.vault().with_file_name("home");
    fs::write(home.join("bin/claude"), agent_programs::CLAUDE_WITH_A_LINE).unwrap();
    let terminal = desk.opens(&desk.new_talk()).unwrap()["terminal"].clone();
    desk.waits("a word", &terminal, |view| view.hears == Hears::Yes);
    fs::write(home.join("does"), "finishes\n").unwrap();
    desk.waits("an answer", &terminal, is_answered);
    let hold = || {
        let on_hold = desk
            .reads
            .hold_agents_on(&desk.host, "claude", &installed_by_atlas());
        on_hold.err()
    };
    until("its rest", || hold().is_none());
    let id = terminal.as_str().unwrap();
    desk.host.write(id, "half a sentence").unwrap();
    until("the words", || hold() == Some(desk.vault()));
    assert!(desk.runs(&terminal));
}

#[test]
fn an_agent_whose_terminal_still_starts_refuses() {
    let desk = PanelDesk::new();
    let home = desk.vault().with_file_name("home");
    let waits = format!(
        "PATH=$HOME/bin:/usr/bin:/bin\nuntil [ -e {}/go ]; do sleep 0.01; done\n",
        home.display()
    );
    fs::write(home.join(".zshrc"), waits).unwrap();
    let terminal = desk.opens(&desk.new_talk()).unwrap()["terminal"].clone();
    let hold = || {
        desk.reads
            .hold_agents_on(&desk.host, "claude", &[desk.vault()])
            .err()
    };
    assert_eq!(hold(), Some(desk.vault()));
    fs::write(home.join("go"), "").unwrap();
    desk.waits("an answer", &terminal, is_answered);
    assert_eq!(hold(), None, "it runs on the person's own");
}
