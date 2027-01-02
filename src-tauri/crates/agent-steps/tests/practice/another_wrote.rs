//! What another program saves while a command of the agent runs.

use std::fs;
use std::path::Path;

use agent_steps::{CallWrites, WriterMark};

use crate::stand_in::{Practice, is_marked, left, lines, over, sh};

fn editor() -> WriterMark {
    WriterMark::Of(vec![2])
}

/// A command that writes `a.txt`, while `meanwhile` happens in the shop.
fn a_command_runs_while(practice: &Practice, meanwhile: impl FnOnce(&Path)) {
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    agent.before("run", &CallWrites::Anything);
    sh(&shop, &over("a.txt", 3, "AGENT"));
    meanwhile(&shop);
    agent.ended("run");
}

fn unsure(practice: &Practice) -> Vec<String> {
    let steps = practice.steps();
    let unsure = steps.iter().flat_map(|step| &step.untold.unsure);
    unsure.cloned().collect()
}

#[test]
fn what_an_editor_saves_while_a_command_runs_stays_and_is_named() {
    for mark in [editor(), WriterMark::Nobodys] {
        let practice = Practice::new();
        a_command_runs_while(&practice, |shop| {
            sh(shop, &over("b.txt", 5, "PERSON"));
            fs::write(shop.join("new.txt"), "PERSON\n").unwrap();
            for name in ["b.txt", "new.txt"] {
                is_marked(&shop.join(name), mark.clone());
            }
        });
        assert_eq!(unsure(&practice), ["b.txt", "new.txt"], "{mark:?}");
        practice.take(&practice.of("claude"));
        assert!(practice.text("b.txt").contains("PERSON"), "{mark:?}");
        assert_eq!(practice.text("new.txt"), "PERSON\n", "{mark:?}");
        assert_eq!(practice.text("a.txt"), lines("a.txt"), "{mark:?}");
    }
}

#[test]
fn a_file_that_an_editor_saved_after_the_command_wrote_it_stays_whole() {
    let practice = Practice::new();
    a_command_runs_while(&practice, |shop| {
        sh(shop, &over("a.txt", 20, "PERSON"));
        is_marked(&shop.join("a.txt"), editor());
    });
    practice.take(&practice.of("claude"));
    let text = practice.text("a.txt");
    assert!(text.contains("PERSON") && text.contains("AGENT"));
}

#[test]
fn a_file_an_editor_saved_after_the_tool_that_named_it_stays() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    agent.before("edit", &CallWrites::These(vec!["a.txt".into()]));
    sh(&shop, &over("a.txt", 3, "AGENT"));
    sh(&shop, &over("a.txt", 20, "PERSON"));
    is_marked(&shop.join("a.txt"), editor());
    agent.ended("edit");
    practice.take(&practice.of("claude"));
    assert!(practice.text("a.txt").contains("PERSON"));
}

#[test]
fn a_folder_that_the_agent_moves_goes_back_whoever_wrote_what_is_in_it() {
    let practice = Practice::new();
    a_command_runs_while(&practice, |shop| {
        sh(shop, "mv deep moved");
        is_marked(&shop.join("moved/c.txt"), editor());
    });
    let plan = practice.plan(&practice.of("claude"));
    assert_eq!(left(&plan), []);
    practice.take(&practice.of("claude"));
    assert_eq!(practice.status(), "");
}

#[test]
fn where_the_computer_tells_nothing_all_is_as_before() {
    let practice = Practice::new();
    a_command_runs_while(&practice, |shop| {
        sh(shop, &over("b.txt", 5, "AGENT"));
        is_marked(&shop.join("b.txt"), WriterMark::NotTold);
    });
    practice.take(&practice.of("claude"));
    assert_eq!(practice.status(), "");
}

/// The rule stands on it: a command of the agent leaves the mark that Atlas itself leaves.
#[test]
fn what_a_started_program_writes_has_the_mark_of_who_started_it() {
    let practice = Practice::new();
    let shop = practice.shop();
    let by_us = shop.join("by-us.txt");
    fs::write(&by_us, "x").unwrap();
    sh(
        &shop,
        "echo x > told.txt; cp told.txt copied.txt; echo x > old.txt; mv old.txt moved.txt; \
         echo x >> a.txt; sed s/line/LINE/ b.txt > t; mv t b.txt; git checkout -q -- deep",
    );
    let ours = WriterMark::on(&by_us);
    for name in ["told.txt", "copied.txt", "moved.txt", "a.txt", "b.txt"] {
        assert_eq!(WriterMark::on(&shop.join(name)), ours, "{name}");
    }
}
