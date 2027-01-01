//! A file that holds a whole copy of what somebody else had not committed may be the last place of it.

use std::collections::HashSet;
use std::fs;
use std::path::Path;

use agent_steps::{CallWrites, Parted, StepId, WatchedTalk};

use crate::stand_in::{Practice, held_key, runs, sh, step_file, told};

pub fn has_the_persons(practice: &Practice) -> bool {
    sh(
        &practice.shop(),
        "grep -rl PERSON --exclude-dir=.git . || true",
    )
    .lines()
    .next()
    .is_some()
}

/// The step that wrote `path` or names it.
fn step_with(practice: &Practice, path: &str) -> HashSet<StepId> {
    let steps = practice.steps().into_iter();
    let has_it = steps.filter(|step| {
        let files = step.files.iter().map(|file| &file.path);
        files.chain(&step.untold.unsure).any(|one| one == path)
    });
    has_it.map(|step| step.id).collect()
}

fn presses(agent: &WatchedTalk, call: &str) {
    assert_eq!(agent.may_go_on(&[call], held_key()), Parted::InTime);
}

/// What changed before the second of two keys is named, and the step has no way back for it.
fn overwrites_between_two_keys(agent: &WatchedTalk, shop: &Path, file: &str) {
    agent.before("overwrites", &CallWrites::Anything);
    agent.asks(Some("overwrites"));
    presses(agent, "overwrites");
    sh(shop, &format!("echo agent > {file}"));
    presses(agent, "overwrites");
    agent.ended("overwrites");
}

#[test]
fn a_copy_that_followed_the_key_of_an_answer_stays_once_its_original_is_gone() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    agent.before("copies", &CallWrites::Anything);
    agent.asks(Some("copies"));
    sh(&shop, "echo PERSON >> a.txt");
    presses(&agent, "copies");
    sh(&shop, "cp a.txt a.bak");
    agent.ended("copies");
    overwrites_between_two_keys(&agent, &shop, "a.txt");
    drop(agent);
    practice.take(&practice.of("claude"));
    assert!(has_the_persons(&practice), "{:#?}", practice.steps());
}

#[test]
fn a_copy_stays_whichever_way_its_original_goes() {
    let copies = [
        "cp a.txt copy.txt",
        "cp a.txt b.txt",
        "cp a.txt first.txt; cp first.txt copy.txt",
        "echo agent >> a.txt; cp a.txt copy.txt",
    ];
    for copies in copies {
        for goes in ["echo agent > a.txt", "git checkout -q -- a.txt", "rm a.txt"] {
            let practice = Practice::new();
            let shop = practice.shop();
            let agent = practice.agent("claude", &shop);
            sh(&shop, "echo PERSON >> a.txt");
            runs(&agent, &shop, copies);
            let last_step = practice.of("claude");
            runs(&agent, &shop, goes);
            drop(agent);
            practice.take(&last_step);
            assert!(has_the_persons(&practice), "{copies}, then {goes}");
        }
    }
}

#[test]
fn a_copy_of_a_copy_or_of_what_was_mixed_stays_too() {
    for (first, then) in [
        ("cp a.txt first.txt", "cp first.txt copy.txt"),
        ("echo agent >> a.txt", "cp a.txt copy.txt"),
    ] {
        for is_opened_again in [false, true] {
            let mut practice = Practice::new();
            let shop = practice.shop();
            let agent = practice.agent("claude", &shop);
            sh(&shop, "echo PERSON >> a.txt");
            runs(&agent, &shop, first);
            drop(agent);
            if is_opened_again {
                practice.is_opened_again_after("true");
            }
            let agent = practice.agent("claude", &shop);
            runs(&agent, &shop, then);
            let last_step = step_with(&practice, "copy.txt");
            runs(&agent, &shop, "echo agent > a.txt; rm -f first.txt");
            drop(agent);
            practice.take(&last_step);
            let shown = format!("{first}, {then}, opened again: {is_opened_again}");
            assert!(has_the_persons(&practice), "{shown}");
        }
    }
}

#[test]
fn a_copy_of_what_is_the_agents_own_or_committed_or_empty_goes() {
    for is_opened_again in [false, true] {
        let mut practice = Practice::new();
        let shop = practice.shop();
        let task = uuid::Uuid::new_v4();
        let agent = practice.desk.watches(task, "claude", &shop);
        sh(&shop, "echo PERSON >> a.txt; touch empty.txt");
        runs(&agent, &shop, "echo agent > own.txt");
        runs(&agent, &shop, "echo more >> own.txt");
        drop(agent);
        if is_opened_again {
            practice.is_opened_again_after("true");
        }
        let agent = practice.desk.watches(task, "claude", &shop);
        let copies = "cp own.txt of-its-own.txt; cp b.txt of-a-commit.txt; touch of-nothing.txt";
        runs(&agent, &shop, copies);
        drop(agent);
        let steps = practice.steps();
        let last_step = steps.last().unwrap();
        let made = ["of-a-commit.txt", "of-its-own.txt", "of-nothing.txt"];
        assert_eq!(
            told(std::slice::from_ref(last_step)),
            (made.to_vec(), vec![])
        );
        practice.take(&practice.of("claude"));
        assert_eq!(practice.status(), " M a.txt\n?? empty.txt\n");
    }
}

#[test]
fn what_the_agent_moved_goes_back_and_stays_where_its_old_place_is_taken() {
    for (file, now) in [("a.txt", " M a.txt\n"), ("own.txt", "?? own.txt\n")] {
        let practice = Practice::new();
        let shop = practice.shop();
        let agent = practice.agent("claude", &shop);
        sh(&shop, &format!("echo PERSON >> {file}"));
        runs(&agent, &shop, &format!("mv {file} moved.txt"));
        let moved = step_with(&practice, "moved.txt");
        practice.take(&moved);
        assert_eq!(practice.status(), now);

        runs(&agent, &shop, &format!("mv {file} moved.txt"));
        let moved = HashSet::from([practice.steps().last().unwrap().id]);
        runs(&agent, &shop, &format!("echo agent > {file}"));
        drop(agent);
        practice.take(&moved);
        assert!(has_the_persons(&practice), "{file}");
    }
}

#[test]
fn what_was_moved_stays_where_a_stash_that_is_gone_had_its_old_place() {
    let practice = Practice::new();
    let shop = practice.shop();
    sh(
        &shop,
        "echo kept >> a.txt; git stash -q; echo PERSON >> a.txt",
    );
    let agent = practice.agent("claude", &shop);
    runs(&agent, &shop, "mv a.txt moved.txt");
    drop(agent);
    sh(&shop, "git stash drop -q");
    practice.take(&practice.of("claude"));
    assert!(has_the_persons(&practice), "{:#?}", practice.steps());
}

#[test]
fn what_was_moved_stays_where_its_old_place_was_taken_since_the_undo_was_shown() {
    let practice = Practice::new();
    let shop = practice.shop();
    sh(&shop, "echo PERSON > own.txt");
    let agent = practice.agent("claude", &shop);
    runs(&agent, &shop, "mv own.txt moved.txt");
    drop(agent);
    let shown = practice.plan(&practice.of("claude"));
    sh(&shop, "echo other > own.txt");
    practice.desk.take_back(&shown).unwrap();
    assert_eq!(practice.text("moved.txt"), "PERSON\n");
    assert_eq!(practice.text("own.txt"), "other\n");
}

#[test]
fn what_was_moved_twice_is_known_by_its_first_place() {
    for is_taken in [false, true] {
        let practice = Practice::new();
        let shop = practice.shop();
        sh(&shop, "echo PERSON > own.txt");
        let agent = practice.agent("claude", &shop);
        runs(&agent, &shop, "mv own.txt once.txt");
        runs(&agent, &shop, "mv once.txt twice.txt");
        drop(agent);
        if is_taken {
            sh(&shop, "echo other > own.txt");
        }
        practice.take(&practice.of("claude"));
        let stands = if is_taken {
            "?? own.txt\n?? twice.txt\n"
        } else {
            "?? own.txt\n"
        };
        assert_eq!(practice.status(), stands);
        assert!(has_the_persons(&practice));
    }
}

#[test]
fn what_one_agent_copied_of_another_at_work_beside_it_stays() {
    let practice = Practice::new();
    let shop = practice.shop();
    let writes = practice.agent("codex", &shop);
    let copies = practice.agent("claude", &shop);
    writes.before("writes", &CallWrites::These(vec!["a.txt".into()]));
    copies.before("copies", &CallWrites::Anything);
    sh(&shop, "echo PERSON > a.txt; cp a.txt copy.txt");
    copies.ended("copies");
    writes.ended("writes");
    runs(&writes, &shop, "echo other > a.txt");
    drop((writes, copies));
    practice.take(&practice.of("claude"));
    assert!(has_the_persons(&practice), "{:#?}", practice.steps());
}

/// A version that did not tell a copy apart wrote it down as the agent's own.
#[test]
fn a_copy_that_an_older_version_took_for_the_agents_says_nothing_of_the_next() {
    let mut practice = Practice::new();
    let shop = practice.shop();
    let task = uuid::Uuid::new_v4();
    let agent = practice.desk.watches(task, "claude", &shop);
    runs(&agent, &shop, "echo PERSON > a.bak");
    drop(agent);
    let log = step_file(&practice);
    let steps = fs::read_to_string(&log).unwrap();
    let as_before = steps.replace(",\"wholeCopies\":\"toldApart\"", "");
    assert!(!as_before.contains("wholeCopies"), "{as_before}");
    fs::write(&log, as_before).unwrap();
    practice.is_opened_again_after("cp a.bak own.txt");

    let agent = practice.desk.watches(task, "claude", &shop);
    runs(&agent, &shop, "cp own.txt copy.txt");
    let copies = step_with(&practice, "copy.txt");
    runs(&agent, &shop, "echo agent > own.txt; rm a.bak");
    drop(agent);
    practice.take(&copies);
    assert!(has_the_persons(&practice), "{:#?}", practice.steps());
}
