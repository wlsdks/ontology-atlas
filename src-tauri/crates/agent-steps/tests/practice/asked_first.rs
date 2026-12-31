//! A call the person is asked about first: what is written until the answer is not the agent's.

use std::path::Path;
use std::thread::sleep;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::stand_in::{Practice, over, runs, sh};
use agent_steps::{CallWrites, Step, WatchedTalk};

fn now() -> i64 {
    let since = SystemTime::now().duration_since(UNIX_EPOCH).unwrap();
    i64::try_from(since.as_millis()).unwrap()
}

fn asks(agent: &WatchedTalk, shop: &Path) {
    agent.before("call", &CallWrites::Anything);
    agent.asks(Some("call"));
    sh(
        shop,
        &format!("{}; echo mine > mine.txt", over("a.txt", 20, "PERSON")),
    );
}

fn told(steps: &[Step]) -> (Vec<&str>, Vec<&str>) {
    let files = steps.iter().flat_map(|step| &step.files);
    let unsure = steps.iter().flat_map(|step| &step.untold.unsure);
    (
        files.map(|file| &*file.path).collect(),
        unsure.map(String::as_str).collect(),
    )
}

#[test]
fn a_call_that_was_refused_or_never_answered_changed_nothing() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    asks(&agent, &shop);
    agent.never_ran("call");
    asks(&agent, &shop);
    agent.ends();
    assert_eq!(practice.steps(), []);
}

#[test]
fn once_the_person_lets_it_go_only_what_follows_is_the_agents() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    asks(&agent, &shop);
    agent.goes_on(Some("call"));
    sh(&shop, &over("a.txt", 3, "CLAUDE"));
    agent.ended("call");
    assert_eq!(told(&practice.steps()), (vec!["a.txt"], vec![]));
    practice.take(&practice.of("claude"));
    let text = practice.text("a.txt");
    assert!(text.contains("PERSON") && !text.contains("CLAUDE"));
}

#[test]
fn what_changed_right_as_the_person_answered_is_named_and_left() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    asks(&agent, &shop);
    sleep(Duration::from_millis(30));
    let answered = now();
    sleep(Duration::from_millis(5));
    // It ran before the look that the key of the person had taken.
    sh(&shop, "echo whose > b.txt");
    agent.may_go_on(None, answered);
    sh(&shop, &over("a.txt", 3, "CLAUDE"));
    agent.ended("call");
    assert_eq!(told(&practice.steps()), (vec!["a.txt"], vec!["b.txt"]));
    practice.take(&practice.of("claude"));
    assert_eq!(practice.text("b.txt"), "whose\n");
    assert!(practice.text("a.txt").contains("PERSON"));
}

#[test]
fn an_answer_nobody_saw_leaves_all_of_it_named() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    let other = practice.agent("codex", &shop);
    asks(&agent, &shop);
    other.before("read", &CallWrites::These(vec!["b.txt".into()]));
    other.ended("read");
    sh(&shop, "echo late > late.txt");
    agent.ended("call");
    let steps = practice.steps();
    let (files, mut unsure) = told(&steps);
    unsure.sort_unstable();
    assert_eq!(
        (files, unsure),
        (vec![], vec!["a.txt", "late.txt", "mine.txt"])
    );
}

#[test]
fn a_call_that_runs_beside_one_that_waits_keeps_its_own() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    agent.before("runs", &CallWrites::Anything);
    agent.before("waits", &CallWrites::Anything);
    agent.asks(Some("waits"));
    sh(&shop, "echo ours > ours.txt");
    agent.ended("runs");
    sh(&shop, "echo mine > mine.txt");
    agent.never_ran("waits");
    assert_eq!(told(&practice.steps()), (vec!["ours.txt"], vec![]));
}

#[test]
fn a_call_left_open_after_an_answer_may_have_been_refused() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    asks(&agent, &shop);
    agent.may_go_on(None, now());
    sh(&shop, "echo whose > b.txt");
    agent.ends();
    let steps = practice.steps();
    let (files, unsure) = told(&steps);
    assert!(files.is_empty() && unsure.contains(&"b.txt"), "{steps:?}");
}

#[test]
fn a_key_that_answered_nothing_makes_no_line_the_agents() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    agent.before("call", &CallWrites::Anything);
    agent.asks(Some("call"));
    agent.may_go_on(Some("call"), now());
    sh(
        &shop,
        &format!("{}; echo mine > mine.txt", over("a.txt", 20, "PERSON")),
    );
    agent.may_go_on(Some("call"), now());
    sh(&shop, "echo whose > b.txt");
    agent.ended("call");
    let steps = practice.steps();
    let (files, mut unsure) = told(&steps);
    unsure.sort_unstable();
    assert_eq!(
        (files, unsure),
        (vec![], vec!["a.txt", "b.txt", "mine.txt"])
    );
}

#[test]
fn what_follows_a_no_in_the_terminal_is_not_of_the_next_call() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    agent.before("refused", &CallWrites::Anything);
    agent.asks(Some("refused"));
    agent.may_go_on(Some("refused"), now());
    for at in ["one", "two"] {
        sh(&shop, &format!("echo mine > before-{at}.txt"));
        runs(&agent, &shop, &format!("echo ours > {at}.txt"));
    }
    sh(&shop, "echo mine > last.txt");
    agent.ends();
    let steps = practice.steps();
    let (files, unsure) = told(&steps);
    assert_eq!(files, ["one.txt", "two.txt"]);
    assert_eq!(unsure, ["before-one.txt", "before-two.txt", "last.txt"]);
}

#[test]
fn a_question_that_names_no_call_leaves_all_that_run_unsure() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    agent.before("one", &CallWrites::Anything);
    agent.asks(None);
    sh(&shop, "echo mine > mine.txt");
    runs(&agent, &shop, "echo ours > ours.txt");
    sh(&shop, "echo mine > other.txt");
    agent.ended("one");
    let steps = practice.steps();
    let (files, unsure) = told(&steps);
    assert_eq!(
        (files, unsure),
        (vec!["ours.txt"], vec!["mine.txt", "other.txt"])
    );
}
