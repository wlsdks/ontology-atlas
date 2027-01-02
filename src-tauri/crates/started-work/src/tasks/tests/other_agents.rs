//! A task with another agent than Claude Code, by a stand-in whose words are made up.

use std::sync::atomic::{AtomicUsize, Ordering};

use agent_programs::{PLAIN_WITH_STATUS, plain_agent};

use super::*;
use crate::{OtherAgent, ToldState};

fn of(id: &str) -> ForThisTask {
    ForThisTask {
        opens: Opens::Other(plain_agent(id).unwrap()),
        ..ForThisTask::default()
    }
}

fn start(desk: &Desk, agent: &str, message: &str) -> StartAnswer {
    let ask = Ask {
        own: of(agent),
        report: ReportAsked::Yes,
        ..desk.ask(message)
    };
    desk.work.start(&Turns::of_the_app(), &ask)
}

#[track_caller]
fn started(desk: &Desk, agent: &str, message: &str) -> StartedTask {
    match start(desk, agent, message) {
        StartAnswer::Started { task } => task,
        other => panic!("{other:?}"),
    }
}

fn says(desk: &Desk, id: Uuid, line: &str) {
    let terminal = desk.row(id).terminals.pop().unwrap();
    desk.work
        .host
        .write(&terminal.id, &format!("{line}\r"))
        .unwrap();
}

#[track_caller]
fn wait_for(desk: &Desk, id: Uuid, state: Option<ToldState>) {
    let told = || desk.row(id).terminals.last().unwrap().told.unwrap().state;
    until(
        || told() == state,
        || format!("{state:?} and not {:?}", told()),
    );
}

#[track_caller]
fn drawn(desk: &Desk, id: Uuid, text: &str) {
    let terminal = desk.row(id).terminals.pop().unwrap();
    let seen = Arc::new(Mutex::new(Vec::new()));
    let (page, host, name) = (
        Arc::clone(&seen),
        desk.work.host.clone(),
        terminal.id.clone(),
    );
    let page = Arc::new(move |bytes: Vec<u8>| {
        page.lock().unwrap().extend_from_slice(&bytes);
        let _ = host.drawn(&name, bytes.len());
        true
    });
    desk.work.host.attach(&terminal.id, page).unwrap();
    let shown = || String::from_utf8_lossy(&seen.lock().unwrap()).into_owned();
    until(|| shown().contains(text), shown);
}

#[test]
fn a_task_has_its_agent_for_good_also_after_a_restart() {
    let mut desk = Desk::new();
    desk.write_program("home/bin/copilot", PLAIN_WITH_STATUS);
    let task = started(&desk, "copilot", "fix login");
    let agent = Some(OtherAgent::from(plain_agent("copilot").unwrap()));
    let named = |task: &StartedTask| {
        let agent = task.other_agent.clone()?;
        Some(OtherAgent {
            opened: None,
            ..agent
        })
    };
    assert_eq!((named(&task), &task.account), (agent.clone(), &None));
    drawn(&desk, task.id, "--interactive=fix login]");
    wait_for(&desk, task.id, Some(ToldState::Working));
    desk.work.list().unwrap();
    assert!(!desk.row(task.id).holds_message, "it took the words up");
    says(&desk, task.id, "state=done");
    wait_for(&desk, task.id, Some(ToldState::Done));
    desk.restart();
    let back = desk.work.list().unwrap().pop().unwrap();
    assert_eq!((back.id, named(&back)), (task.id, agent));
    assert!(back.can_continue && back.cut_off.is_some());
    desk.work
        .continue_with(task.id, "and logout", SIZE)
        .unwrap();
    drawn(&desk, task.id, &format!("given=[{}]", task.session));
    drawn(&desk, task.id, "--interactive=and logout]");
}

#[test]
fn one_that_names_its_conversations_itself_goes_on_with_the_last_of_the_folder() {
    let desk = Desk::new();
    desk.write_program("home/bin/agy", PLAIN_WITH_STATUS);
    let task = started(&desk, "antigravity", "fix login");
    drawn(&desk, task.id, "given=[-i]\r\ngiven=[fix login]");
    wait_for(&desk, task.id, Some(ToldState::Working));
    says(&desk, task.id, "quit 0");
    desk.wait_for_agent(task.id, Agent::Ended { status: 0 });
    wait_for(&desk, task.id, None);
    desk.work.list().unwrap();
    let has_words = |id| {
        let opened = desk.row(id).other_agent.unwrap().opened;
        opened.unwrap().has_words
    };
    assert!(has_words(task.id));
    desk.work.continue_with(task.id, "", SIZE).unwrap();
    drawn(&desk, task.id, "given=[--continue]");
    assert!(
        !has_words(task.id),
        "what comes next is the person's to write"
    );
}

#[test]
fn an_agent_that_is_not_there_makes_nothing() {
    let desk = Desk::new();
    let why = Refusal::NoSuchAgent;
    assert_eq!(
        start(&desk, "opencode", "fix"),
        StartAnswer::Refused { why }
    );
    assert!(!desk.at("shop-worktrees").exists() && desk.kept().is_empty());
}

#[test]
fn a_build_that_knows_no_other_agent_leaves_its_line_alone() {
    let desk = Desk::new();
    desk.write_program("home/bin/copilot", PLAIN_WITH_STATUS);
    started(&desk, "copilot", "fix login");
    let line = fs::read_to_string(desk.kept().pop().unwrap()).unwrap();
    let line: serde_json::Value = serde_json::from_str(&line).unwrap();
    assert_eq!(
        (&line["format"], &line["tool"]),
        (&3.into(), &"copilot".into())
    );
}

#[test]
fn the_words_can_be_copied_from_a_sign_in_until_the_agent_works() {
    let desk = Desk::new();
    let signed_out = PLAIN_WITH_STATUS.replace("state=working", "state=blocked:kind=auth");
    desk.write_program("home/bin/copilot", &signed_out);
    let task = started(&desk, "copilot", "fix login");
    wait_for(&desk, task.id, Some(ToldState::WaitsForSignIn));
    desk.work.list().unwrap();
    assert_eq!(desk.row(task.id).unsent.as_deref(), Some("fix login"));
    says(&desk, task.id, "state=idle");
    wait_for(&desk, task.id, Some(ToldState::Idle));
    desk.work.list().unwrap();
    assert_eq!(desk.row(task.id).unsent.as_deref(), Some("fix login"));
    says(&desk, task.id, "state=working");
    wait_for(&desk, task.id, Some(ToldState::Working));
    desk.work.list().unwrap();
    assert_eq!(desk.row(task.id).unsent, None);
}

#[test]
fn each_state_its_agent_tells_is_called_out_and_read_with_its_task() {
    let desk = Desk::new();
    let calls = Arc::new(AtomicUsize::new(0));
    let counts = Arc::clone(&calls);
    desk.work.when_told(Arc::new(move || {
        counts.fetch_add(1, Ordering::Relaxed);
    }));
    desk.write_program("home/bin/copilot", PLAIN_WITH_STATUS);
    let task = started(&desk, "copilot", "fix login");
    let now = |state| {
        wait_for(&desk, task.id, state);
        let told = desk.work.told_now().pop().unwrap();
        assert_eq!((told.task, told.told.state), (task.id, state));
        calls.load(Ordering::Relaxed)
    };
    let working = now(Some(ToldState::Working));
    assert!(working >= 1);
    says(&desk, task.id, "state=done");
    let done = now(Some(ToldState::Done));
    assert!(done > working);
    says(&desk, task.id, "state=blocked:kind=permission");
    let waits = now(Some(ToldState::WaitsForLeave));
    desk.work.end(&Turns::of_the_app(), task.id).unwrap();
    assert!(now(None) > waits, "a terminal that closed waits for nobody");
}
