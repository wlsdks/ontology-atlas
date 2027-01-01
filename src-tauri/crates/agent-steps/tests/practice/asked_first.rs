//! A call the person is asked about first: what is written until the answer is not the agent's.

use std::cell::RefCell;
use std::path::{Path, PathBuf};
use std::thread::sleep;
use std::time::Duration;

use crate::last_copy::has_the_persons;
use crate::stand_in::{Practice, beside_the_look, held_key, key_at_once, over, runs, sh, told};
use agent_steps::{Becomes, CallWrites, Parted, WatchedTalk};

fn asks(agent: &WatchedTalk, shop: &Path) {
    agent.before("call", &CallWrites::Anything);
    agent.asks(Some("call"));
    sh(
        shop,
        &format!("{}; echo mine > mine.txt", over("a.txt", 20, "PERSON")),
    );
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
fn a_key_that_waits_for_the_look_parts_the_persons_words_from_the_agents() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    asks(&agent, &shop);
    assert_eq!(agent.may_go_on(&["call"], held_key()), Parted::InTime);
    sh(
        &shop,
        &format!("{}; echo ours > b.txt", over("a.txt", 3, "CLAUDE")),
    );
    agent.ended("call");
    assert_eq!(told(&practice.steps()), (vec!["a.txt", "b.txt"], vec![]));
    practice.take(&practice.of("claude"));
    let text = practice.text("a.txt");
    assert!(text.contains("PERSON") && !text.contains("CLAUDE"));
    assert_eq!(practice.text("mine.txt"), "mine\n");
}

#[test]
fn what_changed_before_a_look_that_came_after_the_key_is_named_and_left() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    asks(&agent, &shop);
    sleep(Duration::from_millis(30));
    let key = key_at_once();
    assert_eq!(agent.may_go_on(&["call"], key), Parted::NotYet);
    sleep(Duration::from_millis(5));
    // The program had the key before anybody looked.
    sh(&shop, "echo whose > b.txt");
    agent.may_have_gone_on(&["call"], key.pressed_at);
    sh(&shop, &over("a.txt", 3, "CLAUDE"));
    agent.ended("call");
    assert_eq!(told(&practice.steps()), (vec!["a.txt"], vec!["b.txt"]));
    practice.take(&practice.of("claude"));
    assert_eq!(practice.text("b.txt"), "whose\n");
    assert!(practice.text("a.txt").contains("PERSON"));
}

/// The times of a network disk or an old one may say that nobody touched the file, and somebody did.
#[test]
fn a_tool_that_names_its_file_waits_for_the_look_all_the_same() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    sleep(Duration::from_millis(30));
    agent.before("call", &CallWrites::These(vec!["deep/c.txt".into()]));
    agent.asks(Some("call"));
    let parted = agent.may_go_on(&["call"], key_at_once());
    assert_eq!(parted, Parted::NotYet);
}

/// How a call comes to run, and waits until the desk lets it.
type LetsGo = fn(&WatchedTalk, &CallWrites);

#[test]
fn what_the_person_saves_between_the_look_and_the_start_of_the_call_is_not_the_agents() {
    let ways: [(&str, LetsGo); 3] = [
        ("a key", |agent, writes| {
            agent.before("call", writes);
            agent.asks(Some("call"));
            saves_once_all_is_read();
            assert_eq!(agent.may_go_on(&["call"], held_key()), Parted::InTime);
        }),
        ("an answer in Atlas", |agent, writes| {
            agent.before("call", writes);
            agent.asks(Some("call"));
            saves_once_all_is_read();
            agent.goes_on(Some("call"));
        }),
        ("no question", |agent, writes| {
            agent.before("first", writes);
            agent.asks(Some("first"));
            saves_once_all_is_read();
            agent.before("call", writes);
        }),
    ];
    let clean = CallWrites::Anything;
    let named = CallWrites::These(vec!["b.txt".into()]);
    for (way, lets_go) in ways {
        // The command writes in a file that differed already, and the tool in one that did not.
        for (writes, file) in [(&clean, "a.txt"), (&named, "b.txt")] {
            let practice = Practice::new();
            let shop = practice.shop();
            sh(&shop, "echo mine >> a.txt");
            let agent = practice.agent("claude", &shop);
            SHOP.set((shop.clone(), file));
            lets_go(&agent, writes);
            sh(&shop, &format!("echo agent >> {file}"));
            agent.ended("call");
            drop(agent);
            practice.take(&practice.of("claude"));
            for file in [file, "new.txt"] {
                let text = practice.text(file);
                assert!(text.contains("PERSON"), "{way}, {file}: {text}");
            }
        }
    }
}

thread_local! {
    static SHOP: RefCell<(PathBuf, &'static str)> = const { RefCell::new((PathBuf::new(), "")) };
}

fn saves_once_all_is_read() {
    let saves = || {
        let (shop, file) = SHOP.take();
        sh(
            &shop,
            &format!("echo PERSON >> {file}; echo PERSON > new.txt"),
        );
        sleep(Duration::from_millis(40));
    };
    beside_the_look(Box::new(|| ()), Box::new(saves));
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
    let _ = agent.may_go_on(&["call"], held_key());
    sh(&shop, "echo whose > b.txt");
    agent.ends();
    let steps = practice.steps();
    let (files, unsure) = told(&steps);
    assert!(files.is_empty() && unsure.contains(&"b.txt"), "{steps:?}");
}

#[test]
fn what_changed_between_two_keys_is_named_and_what_follows_the_last_is_the_agents() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    agent.before("call", &CallWrites::Anything);
    agent.asks(Some("call"));
    for word in ["ONE", "TWO"] {
        assert_eq!(agent.may_go_on(&["call"], held_key()), Parted::InTime);
        let by_hand = over("a.txt", 20, word);
        sh(&shop, &format!("{by_hand}; echo mine > {word}.txt"));
    }
    assert_eq!(agent.may_go_on(&["call"], held_key()), Parted::InTime);
    sh(
        &shop,
        &format!("{}; echo ours > b.txt", over("a.txt", 3, "CLAUDE")),
    );
    agent.ended("call");
    let steps = practice.steps();
    let (files, mut unsure) = told(&steps);
    unsure.sort_unstable();
    unsure.dedup();
    assert_eq!(files, ["a.txt", "b.txt"]);
    assert_eq!(unsure, ["ONE.txt", "TWO.txt", "a.txt"]);
    practice.take(&practice.of("claude"));
    let text = practice.text("a.txt");
    assert!(text.contains("ONE") && !text.contains("CLAUDE"), "{text}");
}

#[test]
fn a_key_for_which_nobody_looks_leaves_all_named_until_the_next_look() {
    for is_looked_at_again in [false, true] {
        let practice = Practice::new();
        let shop = practice.shop();
        let agent = practice.agent("claude", &shop);
        asks(&agent, &shop);
        agent.may_have_gone_unseen(&["call"]);
        sh(&shop, "echo whose > b.txt");
        if is_looked_at_again {
            let _ = agent.may_go_on(&["call"], held_key());
        }
        sh(&shop, "echo late > late.txt");
        agent.ended("call");
        let steps = practice.steps();
        let (files, mut unsure) = told(&steps);
        unsure.sort_unstable();
        let mut named = vec!["a.txt", "b.txt", "late.txt", "mine.txt"];
        let ours = if is_looked_at_again {
            vec![named.remove(2)]
        } else {
            vec![]
        };
        assert_eq!((files, unsure), (ours, named));
    }
}

#[test]
fn what_follows_a_no_in_the_terminal_is_not_of_the_next_call() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    agent.before("refused", &CallWrites::Anything);
    agent.asks(Some("refused"));
    let _ = agent.may_go_on(&["refused"], held_key());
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

/// As most editors do: the file has the name and is another one.
#[test]
fn what_an_editor_replaced_while_a_key_waited_stays_wherever_the_agent_puts_it() {
    for (script, stays_in) in [
        ("mv own.txt last.txt", "last.txt"),
        ("mv own.txt b.txt", "b.txt"),
        ("cp own.txt last.txt; rm own.txt", "last.txt"),
    ] {
        let practice = Practice::new();
        let shop = practice.shop();
        sh(&shop, "echo first > own.txt");
        let agent = practice.agent("claude", &shop);
        agent.before("moves", &CallWrites::Anything);
        agent.asks(Some("moves"));
        let saves = {
            let shop = shop.clone();
            move || {
                sh(&shop, "echo PERSON > own.tmp; mv own.tmp own.txt");
            }
        };
        beside_the_look(Box::new(|| ()), Box::new(saves));
        assert_eq!(agent.may_go_on(&["moves"], held_key()), Parted::InTime);
        sh(&shop, script);
        agent.ended("moves");
        drop(agent);
        let plan = practice.plan(&practice.of("claude"));
        let changed = plan
            .files
            .iter()
            .filter(|file| file.becomes == Becomes::TakenBack);
        let changed: Vec<&str> = changed.map(|file| &*file.path).collect();
        assert!(!changed.contains(&stays_in), "{script}");
        practice.desk.take_back(&plan).unwrap();
        assert!(has_the_persons(&practice), "{script}");
    }
}

/// Only where nobody but the person can have written it is a file that changed meanwhile theirs.
#[test]
fn what_one_call_writes_while_another_waits_for_the_look_is_its_own() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    runs(&agent, &shop, "echo first > made.txt");
    agent.before("writes", &CallWrites::Anything);
    let writes = {
        let shop = shop.clone();
        move || {
            sh(&shop, "echo second > made.txt");
        }
    };
    beside_the_look(Box::new(|| ()), Box::new(writes));
    agent.before("beside", &CallWrites::These(vec!["b.txt".into()]));
    sh(&shop, "echo beside > b.txt");
    agent.ended("beside");
    agent.ended("writes");
    drop(agent);
    let steps = practice.steps();
    assert_eq!(told(&steps).1, Vec::<&str>::new());
    practice.take(&practice.of("claude"));
    assert_eq!(practice.status(), "");
}
