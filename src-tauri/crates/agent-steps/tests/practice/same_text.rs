//! Two agents write the very same text, each in a worktree of its own. To take the one out where the work of
//! both may have come together would take out the other.

use std::fs;
use std::path::{Path, PathBuf};

use agent_steps::{Becomes, CallWrites, StepId, WatchedTalk, WhyLeft};

use crate::stand_in::{Practice, desk_in, left, sh, step_file};

const PAGE: &str = "echo SAME > page.txt";

/// As a tool does that names the file and is given its text.
fn writes(agent: &WatchedTalk, folder: &Path, script: &str) {
    let files = ["page.txt", "a.txt"].map(|name| folder.join(name));
    agent.before("writes", &CallWrites::These(files.to_vec()));
    sh(folder, script);
    agent.ended("writes");
}

/// Claude Code wrote the page in `one`, and then Codex the same in `two`.
fn two_worktrees() -> (Practice, PathBuf, PathBuf) {
    let practice = Practice::new();
    sh(
        &practice.shop(),
        "git worktree add -q -b one ../one; git worktree add -q -b two ../two",
    );
    let at = |name: &str| practice.root.path().join(name);
    let (one, two) = (at("one"), at("two"));
    writes(&practice.agent("claude", &one), &one, PAGE);
    writes(&practice.agent("codex", &two), &two, PAGE);
    (practice, one, two)
}

#[test]
fn the_page_stays_in_the_worktree_that_took_in_the_others_work() {
    let (practice, one, two) = two_worktrees();
    for folder in [&one, &two] {
        sh(folder, "git add -A; git commit -qm page");
    }
    sh(&two, "git merge -q --no-edit one");
    for agent in ["codex", "claude"] {
        let plan = practice.desk.plan(&two, &practice.of(agent)).unwrap();
        practice.desk.take_back(&plan).unwrap();
        assert_eq!(sh(&two, "cat page.txt"), "SAME\n", "{agent} was taken back");
    }
}

#[test]
fn the_page_of_two_merged_tasks_stays_in_the_project_whichever_is_taken_back() {
    for order in [["claude", "codex"], ["codex", "claude"]] {
        for is_gone in [false, true] {
            let (practice, one, two) = two_worktrees();
            for (name, folder) in [("one", &one), ("two", &two)] {
                sh(folder, "git add -A; git commit -qm page");
                sh(&practice.shop(), &format!("git merge -q --no-edit {name}"));
                if is_gone {
                    sh(&practice.shop(), &format!("git worktree remove ../{name}"));
                }
            }
            for agent in order {
                practice.take(&practice.of(agent));
                let page = practice.shop().join("page.txt");
                assert!(page.exists(), "{agent} first of {order:?}, gone: {is_gone}");
            }
            practice.take(&(&practice.of("claude") | &practice.of("codex")));
            assert_eq!(practice.text("page.txt"), "SAME\n");
        }
    }
}

/// It is refused in its own worktree too: nothing but the log tells where the text has gone since.
#[test]
fn the_page_stays_where_the_first_of_the_two_wrote_it_and_says_who_else_did() {
    let (practice, one, _) = two_worktrees();
    let practice = practice.opened_again();
    let plan = practice.desk.plan(&one, &practice.of("claude")).unwrap();
    let by: Vec<StepId> = practice.of("codex").into_iter().collect();
    assert_eq!(left(&plan), [("page.txt", &WhyLeft::AlsoWritten { by })]);
}

#[test]
fn one_step_of_several_stays_where_another_wrote_what_they_led_to() {
    let practice = Practice::new();
    sh(&practice.shop(), "git worktree add -q -b two ../two");
    let (shop, two) = (practice.shop(), practice.root.path().join("two"));
    let mut claude = practice.agent("claude", &shop);
    writes(&claude, &shop, "(echo top; cat a.txt) > b; mv b a.txt");
    let second = claude.asked(1);
    writes(&claude, &shop, "echo end >> a.txt");
    let codex = practice.agent("codex", &two);
    writes(
        &codex,
        &two,
        "(echo top; cat a.txt; echo end) > b; mv b a.txt",
    );
    let both = practice.text("a.txt");
    let steps = practice.steps().into_iter();
    let first = steps.filter(|step| {
        step.of()
            .is_some_and(|of| of.agent == "claude" && of.request != second)
    });
    practice.take(&first.map(|step| step.id).collect());
    assert_eq!(practice.text("a.txt"), both);
}

#[test]
fn what_was_brought_back_stays_once_another_wrote_it_too() {
    let practice = Practice::new();
    sh(&practice.shop(), "git worktree add -q -b two ../two");
    let (shop, two) = (practice.shop(), practice.root.path().join("two"));
    writes(&practice.agent("claude", &shop), &shop, PAGE);
    let undone = practice.take(&practice.of("claude")).step.unwrap();
    let brought = practice.take(&[undone].into()).step.unwrap();
    writes(&practice.agent("codex", &two), &two, PAGE);
    practice.take(&[brought].into());
    assert_eq!(practice.text("page.txt"), "SAME\n");
}

#[test]
fn what_others_wrote_otherwise_or_only_had_before_is_no_reason_to_stay() {
    let practice = Practice::new();
    let shop = practice.shop();
    writes(&practice.agent("claude", &shop), &shop, PAGE);
    sh(
        &shop,
        "git add -A; git commit -qm page; git worktree add -q -b two ../two",
    );
    let two = practice.root.path().join("two");
    writes(
        &practice.agent("codex", &two),
        &two,
        "echo MORE >> page.txt",
    );
    // Claude Code again, in another worktree.
    let steps = practice.steps();
    let task = steps[0].of().unwrap().task;
    let again = practice.desk.watches(task, "claude", &two);
    writes(&again, &two, PAGE);
    practice.take(&[steps[0].id].into());
    assert!(!shop.join("page.txt").exists());
}

#[test]
fn what_a_look_could_not_tell_apart_may_be_the_others() {
    let practice = Practice::new();
    sh(&practice.shop(), "git worktree add -q -b two ../two");
    let (shop, two) = (practice.shop(), practice.root.path().join("two"));
    writes(&practice.agent("claude", &shop), &shop, PAGE);
    let codex = practice.agent("codex", &two);
    codex.before("first", &CallWrites::These(vec![two.join("page.txt")]));
    sh(&two, PAGE);
    codex.went_without("first");
    codex.ended("first");
    practice.take(&practice.of("claude"));
    assert_eq!(practice.text("page.txt"), "SAME\n");
}

/// The step that was written first goes first, so what tells of another writer outlives the one it protects. Only
/// one that begins once nothing tells of the other any more is taken for the only writer.
#[test]
fn once_nothing_tells_of_the_other_the_page_goes() {
    let (practice, one, two) = two_worktrees();
    let file = step_file(&practice);
    let steps = fs::read_to_string(&file).unwrap();
    let past_its_days = |agent: &str| {
        let lines = steps.lines().map(|line| {
            if line.contains(agent) {
                line.replace("\"endedAt\":", "\"endedAt\":1,\"was\":")
            } else {
                line.to_owned()
            }
        });
        lines.map(|line| line + "\n").collect::<String>()
    };
    let Practice { root, desk } = practice;
    drop(desk);
    fs::write(&file, past_its_days("claude")).unwrap();
    let practice = Practice {
        desk: desk_in(root.path()),
        root,
    };
    let plan = practice.desk.plan(&two, &practice.of("codex")).unwrap();
    assert!(plan.files.is_empty(), "what was in doubt stays in doubt");

    let Practice { root, desk } = practice;
    drop(desk);
    fs::write(&file, past_its_days("codex").replace("claude", "late")).unwrap();
    let practice = Practice {
        desk: desk_in(root.path()),
        root,
    };
    let plan = practice.desk.plan(&one, &practice.of("late")).unwrap();
    assert_eq!(plan.files[0].becomes, Becomes::TakenBack);
}
