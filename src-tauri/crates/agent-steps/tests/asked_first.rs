//! A call the person is asked about first: what is written until the answer is not the agent's.

#![cfg(unix)]
#![expect(
    clippy::unwrap_used,
    reason = "a test fails by panicking and plays the agents with a shell"
)]

mod stand_in;

use std::path::Path;
use std::thread::sleep;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use agent_steps::{CallWrites, Step, WatchedTalk};
use stand_in::{Practice, over, sh};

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
    agent.goes_on(Some("call"), None);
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
    agent.goes_on(None, Some(answered));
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
    agent.goes_on(None, Some(now()));
    sh(&shop, "echo whose > b.txt");
    agent.ends();
    let steps = practice.steps();
    let (files, unsure) = told(&steps);
    assert!(files.is_empty() && unsure.contains(&"b.txt"), "{steps:?}");
}
