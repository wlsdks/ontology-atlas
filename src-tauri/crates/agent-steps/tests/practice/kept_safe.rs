//! What is the person's own stays, however an agent's call touches it.

use std::collections::HashSet;
use std::path::PathBuf;
use std::thread::sleep;
use std::time::Duration;

use agent_steps::{CallWrites, Limits, Step, StepId};

use crate::stand_in::{Practice, desk_with, left, lines, runs, sh, told};

#[test]
fn an_ignored_file_of_the_person_that_a_call_lets_git_see_stays_and_is_not_copied() {
    let ways = [
        ("the rules go", "echo other/ > .gitignore"),
        ("a switch to other rules", "git switch -q open"),
        ("it is staged", "git add -f out/notes.txt"),
        (
            "it is committed",
            "git add -f out/notes.txt; git commit -qm n",
        ),
        ("it is moved out", "mv out/notes.txt notes.txt"),
        ("its folder is moved out", "mv out shown"),
        ("it takes the place of a file", "mv out/notes.txt b.txt"),
        (
            "it takes the place of a file and is committed",
            "mv out/notes.txt b.txt; git commit -qam n",
        ),
        ("a repository in it goes", "rm -rf vendor/.git"),
        (
            "a repository in it goes and a file of it is written anew",
            "rm -rf vendor/.git; cp vendor/own.txt x; echo more >> x; mv x vendor/own.txt",
        ),
    ];
    for (what, script) in ways {
        let practice = Practice::new();
        let shop = practice.shop();
        let before = "git switch -qc open; git rm -q .gitignore; git commit -qm open; git switch -q main; \
                      mkdir out; echo MYOWNWORDS > out/notes.txt; \
                      git init -q vendor; echo MYOWNWORDS > vendor/own.txt; sleep 0.05";
        sh(&shop, before);
        let agent = practice.agent("claude", &shop);
        runs(&agent, &shop, script);
        let kept = sh(practice.root.path(), "grep -rl MYOWNWORDS kept || true");
        assert_eq!(kept, "", "{what}: it was copied");
        practice.take(&practice.of("claude"));
        let still = sh(&shop, "grep -rl MYOWNWORDS --exclude-dir=.git . | sort");
        assert_eq!(still.lines().count(), 2, "{what}: {still}");
    }
}

/// Whoever writes a file anew gives it a new time of its making, as a file that came has.
#[test]
fn an_ignored_file_that_a_call_writes_anew_and_shows_is_still_the_persons() {
    let anew = "sed -i.old s/second/2nd/ notes.log; rm notes.log.old";
    let below = "sed -i.old s/second/2nd/ mine/plan.txt; rm mine/plan.txt.old";
    let ways: &[&[&str]] = &[
        &[anew, "rm .gitignore"],
        &["mv notes.log x; (cat x; echo more) > notes.log; rm x; rm .gitignore"],
        &["git stash -qa; git stash pop -q; rm .gitignore"],
        &["git stash -qa", "git stash pop -q; rm .gitignore"],
        &["rm .gitignore; SED"],
        &["SED; git add -f notes.log"],
        &["SED; git add -f notes.log; git commit -qm n"],
        &["BELOW; rm .gitignore"],
        &["BELOW; git add -f mine/plan.txt"],
        &["BELOW; git add -f mine/plan.txt; git commit -qm n"],
    ];
    for scripts in ways {
        let practice = Practice::new();
        let shop = practice.shop();
        let before = "printf 'notes.log*\\nmine/\\n' >> .gitignore; git add .gitignore; git commit -qm rules; \
                      mkdir mine; printf 'MYOWNWORDS\\nsecond\\n' | tee notes.log > mine/plan.txt; sleep 0.05";
        sh(&shop, before);
        let agent = practice.agent("claude", &shop);
        for script in *scripts {
            let script = script.replace("SED", anew).replace("BELOW", below);
            runs(&agent, &shop, &script);
        }
        let kept = sh(practice.root.path(), "grep -rl MYOWNWORDS kept || true");
        assert_eq!(kept, "", "{scripts:?}: it was copied");
        practice.take(&practice.of("claude"));
        let still = sh(&shop, "cat notes.log mine/plan.txt | grep -c MYOWNWORDS");
        assert_eq!(still.trim(), "2", "{scripts:?}");
    }
}

#[test]
fn what_took_the_place_of_a_file_goes_back_where_it_was_known_or_is_no_older() {
    let ways: [&[&str]; 8] = [
        &["mv deep/c.txt b.txt"],
        &["echo agent > made.txt", "mv made.txt b.txt"],
        &["echo agent >> b.txt", "mv deep/c.txt b.txt"],
        &["echo agent > ../made.txt; mv ../made.txt b.txt"],
        &["chmod +x b.txt"],
        &["echo agent >> b.txt", "chmod +x b.txt"],
        &["echo agent >> b.txt", "git commit -qam agent"],
        &[
            "echo agent >> b.txt; git commit -qam agent",
            "git reset -q --soft HEAD~1",
        ],
    ];
    for steps in ways {
        let practice = Practice::new();
        let shop = practice.shop();
        sh(&shop, "sleep 0.05");
        let agent = practice.agent("claude", &shop);
        for step in steps {
            runs(&agent, &shop, step);
            sh(&shop, "sleep 0.05");
        }
        drop(agent);
        assert_eq!(told(&practice.steps()).1, Vec::<&str>::new(), "{steps:?}");
        practice.take(&practice.of("claude"));
        assert_eq!(practice.text("b.txt"), lines("b.txt"), "{steps:?}");
        assert!(shop.join("deep/c.txt").exists(), "{steps:?}");
        let rights = sh(&shop, "[ -x b.txt ] && echo runs || true");
        assert_eq!(rights, "", "{steps:?}");
    }
}

/// The same where the agent had changed the file before.
#[test]
fn an_ignored_file_that_takes_the_place_of_a_changed_one_stays() {
    let practice = Practice::new();
    let shop = practice.shop();
    sh(&shop, "mkdir out; echo PERSON > out/notes.txt; sleep 0.05");
    let agent = practice.agent("claude", &shop);
    runs(&agent, &shop, "echo agent >> b.txt");
    runs(&agent, &shop, "mv out/notes.txt b.txt");
    drop(agent);
    practice.take(&practice.of("claude"));
    assert_eq!(practice.text("b.txt"), "PERSON\n");
}

#[test]
fn a_file_the_agent_moved_goes_back_all_the_same() {
    for script in [
        "mv a.txt moved.txt",
        "git mv a.txt moved.txt",
        "git mv a.txt moved.txt; git commit -qm moved",
        "mv deep deeper",
        "git mv deep deeper; git commit -qm moved",
        "mv mine.txt yours.txt",
    ] {
        let practice = Practice::new();
        let shop = practice.shop();
        sh(&shop, "echo mine > mine.txt; sleep 0.05");
        let agent = practice.agent("claude", &shop);
        runs(&agent, &shop, script);
        practice.take(&practice.of("claude"));
        let there = sh(&shop, "find . -name '*.txt' -not -path './.git/*' | sort");
        assert_eq!(
            there, "./a.txt\n./b.txt\n./deep/c.txt\n./mine.txt\n",
            "{script}"
        );
        assert_eq!(practice.text("deep/c.txt"), lines("deep/c.txt"));
    }
}

/// As where the disk takes `a.txt` and `A.txt` for one name. Here a second name of the same file plays that.
#[test]
fn two_names_of_one_file_are_never_a_file_that_goes() {
    for script in [
        "ln a.txt z.txt; git rm -q --cached a.txt; git add z.txt",
        "ln a.txt z.txt; git rm -q --cached a.txt; git add z.txt; git commit -qm name",
        "ln a.txt x.txt; echo more >> x.txt",
    ] {
        let practice = Practice::new();
        let shop = practice.shop();
        let agent = practice.agent("claude", &shop);
        runs(&agent, &shop, script);
        let names = sh(&shop, "ls");
        practice.take(&practice.of("claude"));
        assert_eq!(sh(&shop, "ls"), names, "{script}");
    }
}

#[cfg(target_os = "macos")]
#[test]
fn a_new_case_of_a_name_leaves_the_one_file_there_is() {
    for script in [
        "git mv a.txt A.txt",
        "git mv a.txt A.txt; git commit -qm name",
        "git mv a.txt A.txt; cp A.txt x; echo more >> x; mv x A.txt",
    ] {
        let practice = Practice::new();
        let shop = practice.shop();
        let agent = practice.agent("claude", &shop);
        runs(&agent, &shop, script);
        let stood = practice.text("a.txt");
        practice.take(&practice.of("claude"));
        assert_eq!(practice.text("a.txt"), stood, "{script}");
    }
}

/// The person's own change to a file of which Git was told to look past every change shows once that ends.
#[test]
fn a_change_git_was_told_to_look_past_is_not_the_agents() {
    for flag in ["skip-worktree", "assume-unchanged"] {
        for script in [
            "true",
            "echo more >> a.txt",
            "sed -i.old s/1/one/ a.txt; rm a.txt.old",
        ] {
            let practice = Practice::new();
            let shop = practice.shop();
            sh(
                &shop,
                &format!("git update-index --{flag} a.txt; echo MYOWNWORDS >> a.txt; sleep 0.05"),
            );
            let agent = practice.agent("claude", &shop);
            runs(
                &agent,
                &shop,
                &format!("git update-index --no-{flag} a.txt; {script}"),
            );
            practice.take(&practice.of("claude"));
            assert!(
                practice.text("a.txt").contains("MYOWNWORDS"),
                "{flag}: {script}"
            );
        }
    }
}

const GROWS: &str = "head -c 90000 /dev/urandom > big.bin";

/// A repository with a second worktree, whose copies take too much room after a few calls.
fn crowded() -> (Practice, PathBuf, PathBuf) {
    let practice = Practice::new();
    let (shop, other) = (practice.shop(), practice.root.path().join("other"));
    sh(&shop, &format!("git worktree add -q {}", other.display()));
    let limits = Limits {
        days: 14,
        bytes: 400_000,
    };
    let desk = desk_with(practice.root.path(), limits);
    (Practice { desk, ..practice }, shop, other)
}

fn step_with(practice: &Practice, path: &str) -> HashSet<StepId> {
    let has_it = |step: &Step| step.files.iter().any(|file| file.path == path);
    let step = practice.steps().into_iter().rev().find(has_it);
    HashSet::from([step.expect("the edit is kept").id])
}

/// What the person left uncommitted is copied at each look and named by no step, so it goes first when
/// the copies take too much room.
#[test]
fn the_persons_work_comes_back_after_its_copies_were_swept() {
    let (practice, shop, other) = crowded();
    sh(&shop, "head -c 100000 /dev/urandom | base64 > mine.txt");
    // A look remembers a file only once its time can tell a later write.
    sleep(Duration::from_millis(2_100));
    let mine = practice.text("mine.txt");
    let agent = practice.agent("claude", &shop);
    for _ in 0..6 {
        runs(&agent, &shop, GROWS);
    }
    // A call waits here while those of another worktree fill the same store.
    agent.before("edit", &CallWrites::Anything);
    let beside = practice.agent("codex", &other);
    for _ in 0..6 {
        runs(&beside, &other, GROWS);
    }
    sh(&shop, "echo of the agent >> mine.txt");
    agent.ended("edit");
    let edit = step_with(&practice, "mine.txt");
    assert_eq!(left(&practice.plan(&edit)), []);
    practice.take(&edit);
    assert!(
        practice.text("mine.txt") == mine,
        "the person's text is back"
    );
}

/// What the commit had is copied as the change is seen, and no step names it until the call has ended.
#[test]
fn a_committed_file_comes_back_though_its_call_ran_on_through_a_sweep() {
    let (practice, shop, other) = crowded();
    let make =
        "head -c 100000 /dev/urandom | base64 > clean.txt; git add clean.txt; git commit -qm clean";
    sh(&shop, make);
    let clean = practice.text("clean.txt");
    let agent = practice.agent("claude", &shop);
    agent.before("edit", &CallWrites::Anything);
    sh(&shop, "echo of the agent >> clean.txt");
    agent.before("beside it", &CallWrites::Anything);
    let beside = practice.agent("codex", &other);
    for _ in 0..4 {
        runs(&beside, &other, GROWS);
    }
    agent.ended("edit");
    agent.ended("beside it");
    let edit = step_with(&practice, "clean.txt");
    assert_eq!(left(&practice.plan(&edit)), []);
    practice.take(&edit);
    assert!(
        practice.text("clean.txt") == clean,
        "the commit's text is back"
    );
}
