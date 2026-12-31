//! What is the person's own stays, however an agent's call touches it.

#![cfg(unix)]

mod stand_in;

use stand_in::{Practice, lines, runs, sh};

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
        ("a repository in it goes", "rm -rf vendor/.git"),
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
        "ln a.txt A.txt; git rm -q --cached a.txt; git add A.txt",
        "ln a.txt A.txt; git rm -q --cached a.txt; git add A.txt; git commit -qm name",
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
