//! Two agents write the very same text, each in a worktree of its own.

use std::path::{Path, PathBuf};

use agent_steps::{CallWrites, WatchedTalk, WhyLeft};

use crate::stand_in::{Practice, left, now, over, runs, sh, told};

const PAGE: &str = "echo SAME > page.txt";

/// The one agent has written the page in `one`, and the other begins in `two`.
fn two_worktrees() -> (Practice, PathBuf, PathBuf) {
    let practice = Practice::new();
    sh(
        &practice.shop(),
        "git worktree add -q -b one ../one; git worktree add -q -b two ../two",
    );
    let (one, two) = (
        practice.root.path().join("one"),
        practice.root.path().join("two"),
    );
    writes(&practice.agent("claude", &one), &one, "page.txt", PAGE);
    (practice, one, two)
}

/// As a tool does that names the file and is given its text.
fn writes(agent: &WatchedTalk, folder: &Path, file: &str, script: &str) {
    agent.before("writes", &CallWrites::These(vec![folder.join(file)]));
    sh(folder, script);
    agent.ended("writes");
}

/// What the steps of the other one tell of the page: whether it can be taken back.
fn is_its_own(practice: &Practice) -> bool {
    let steps = practice.steps();
    let other = steps.into_iter();
    let other = other.filter(|step| step.of().is_some_and(|of| of.agent == "codex"));
    let other: Vec<_> = other.collect();
    let (files, unsure) = told(&other);
    let stood = other.iter().flat_map(|step| &step.untold.was_there);
    let in_doubt = unsure.iter().copied().chain(stood.map(String::as_str));
    let (is_own, is_in_doubt) = (
        files.contains(&"page.txt"),
        in_doubt.into_iter().any(|path| path == "page.txt"),
    );
    assert_ne!(is_own, is_in_doubt, "{files:?} {unsure:?}");
    is_own
}

#[test]
fn what_an_agent_wrote_by_name_is_its_own_whatever_stands_in_another_worktree() {
    for is_opened_again in [false, true] {
        let (mut practice, one, two) = two_worktrees();
        if is_opened_again {
            practice = practice.opened_again();
        }
        writes(&practice.agent("codex", &two), &two, "page.txt", PAGE);
        assert!(is_its_own(&practice));
        let plan = practice.desk.plan(&two, &practice.of("codex")).unwrap();
        practice.desk.take_back(&plan).unwrap();
        assert!(!two.join("page.txt").exists());
        assert_eq!(sh(&one, "cat page.txt"), "SAME\n");
    }
}

#[test]
fn an_edit_that_led_to_the_same_text_goes_and_leaves_what_the_person_had_there() {
    let practice = Practice::new();
    sh(
        &practice.shop(),
        &format!(
            "{}; git commit -qam mine; git worktree add -q ../one; git worktree add -q ../two",
            over("a.txt", 5, "PERSON")
        ),
    );
    for (agent, name) in [("claude", "one"), ("codex", "two")] {
        let folder = practice.root.path().join(name);
        let edit = over("a.txt", 20, "AGENT");
        writes(&practice.agent(agent, &folder), &folder, "a.txt", &edit);
    }
    let two = practice.root.path().join("two");
    let plan = practice.desk.plan(&two, &practice.of("codex")).unwrap();
    practice.desk.take_back(&plan).unwrap();
    assert_eq!(
        sh(&two, "git status --porcelain; grep -c PERSON a.txt"),
        "1\n"
    );
}

/// The worktrees share the stashes, the branches and the disk.
#[test]
fn what_a_command_may_have_fetched_from_another_worktree_stays() {
    let commit = "git add page.txt; git commit -qm page";
    let ways = [
        ("git stash -qu", "git stash pop -q"),
        (commit, "git checkout -q one -- page.txt"),
        (commit, "git merge -q --squash one"),
        ("true", "cp ../one/page.txt ."),
        ("true", "mv ../one/page.txt ."),
        ("true", PAGE),
    ];
    for (there, here) in ways {
        let (practice, one, two) = two_worktrees();
        sh(&one, there);
        runs(&practice.agent("codex", &two), &two, here);
        assert!(!is_its_own(&practice), "{there}, {here}");
        let plan = practice.desk.plan(&two, &practice.of("codex")).unwrap();
        practice.desk.take_back(&plan).unwrap();
        assert_eq!(sh(&two, "cat page.txt"), "SAME\n", "{there}, {here}");
    }
}

/// Which of the two wrote it, nobody can say.
#[test]
fn a_command_beside_the_call_that_names_the_file_leaves_it_in_doubt() {
    for of_another_agent in [false, true] {
        let (practice, one, two) = two_worktrees();
        sh(&one, "git add page.txt; git commit -qm page");
        let agent = practice.agent("codex", &two);
        let other = practice.agent("claude", &two);
        let runs_beside = if of_another_agent { &other } else { &agent };
        runs_beside.before("fetches", &CallWrites::Anything);
        writes(&agent, &two, "page.txt", "git checkout -q one -- page.txt");
        runs_beside.ended("fetches");
        assert!(!is_its_own(&practice), "of another: {of_another_agent}");
    }
}

#[test]
fn what_the_person_had_in_the_same_worktree_stays_in_doubt() {
    for is_opened_again in [false, true] {
        let (mut practice, _, two) = two_worktrees();
        sh(&two, PAGE);
        let mut agent = practice.agent("codex", &two);
        writes(&agent, &two, "page.txt", "echo OTHER > page.txt");
        if is_opened_again {
            drop(agent);
            practice = practice.opened_again();
            agent = practice.agent("codex", &two);
        }
        let last = agent.asked(1);
        writes(&agent, &two, "page.txt", PAGE);
        let steps = practice.steps().into_iter();
        let steps = steps.filter(|step| step.of().is_some_and(|of| of.request == last));
        let steps: Vec<_> = steps.collect();
        assert_eq!(told(&steps), (vec![], vec!["page.txt"]));
    }
}

#[test]
fn what_the_person_may_have_written_while_a_call_waited_stays() {
    let names_it = |two: &Path| CallWrites::These(vec![two.join("page.txt")]);

    let (practice, _, two) = two_worktrees();
    let agent = practice.agent("codex", &two);
    agent.before("asked", &names_it(&two));
    agent.asks(Some("asked"));
    sh(&two, PAGE);
    agent.may_go_on(Some("asked"), now());
    agent.ended("asked");
    assert!(!is_its_own(&practice), "it waited for an answer");

    let (practice, _, two) = two_worktrees();
    let agent = practice.agent("codex", &two);
    agent.before("stopped", &names_it(&two));
    sh(&two, PAGE);
    agent.ends();
    assert!(!is_its_own(&practice), "it was never heard to end");

    let (practice, _, two) = two_worktrees();
    let agent = practice.agent("codex", &two);
    agent.before("late", &names_it(&two));
    agent.went_without("late");
    sh(&two, PAGE);
    agent.ended("late");
    assert!(!is_its_own(&practice), "nobody had looked before");
}

/// The project has the page once, from both.
#[test]
fn the_page_of_two_merged_tasks_goes_from_the_project_only_with_both() {
    for is_gone in [false, true] {
        let (practice, one, two) = two_worktrees();
        writes(&practice.agent("codex", &two), &two, "page.txt", PAGE);
        for (name, folder) in [("one", &one), ("two", &two)] {
            sh(folder, "git add -A; git commit -qm page");
            sh(&practice.shop(), &format!("git merge -q --no-edit {name}"));
            if is_gone {
                sh(&practice.shop(), &format!("git worktree remove ../{name}"));
            }
        }
        let first = practice.of("claude").into_iter().collect();
        let plan = practice.plan(&practice.of("codex"));
        let why = WhyLeft::ChangedSince { by: first };
        assert_eq!(left(&plan), [("page.txt", &why)], "gone: {is_gone}");
        practice.desk.take_back(&plan).unwrap();
        assert_eq!(practice.text("page.txt"), "SAME\n");

        practice.take(&(&practice.of("claude") | &practice.of("codex")));
        assert!(!practice.shop().join("page.txt").exists());
    }
}
