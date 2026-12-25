//! The acts Atlas names and leaves to a terminal, and a merge of several branches.

use super::*;

/// `count` commits on `work` that each change the same line, and `main` with its own.
fn commits(label: &str, count: usize) -> Planted {
    let planted = Planted::new(label, &[("a.txt", COMMON), ("b.txt", "b\n")]);
    planted.git(&["switch", "-qc", "work"]);
    for at in 1..=count {
        planted.write("a.txt", format!("one\nwork {at}\nthree\n"));
        planted.commit_all(&format!("work {at}"));
    }
    planted.git(&["switch", "-q", "main"]);
    planted.write("a.txt", OURS);
    planted.commit_all("ours");
    planted
}

fn short(planted: &Planted, name: &str) -> Value {
    json!(planted.git(&["rev-parse", "--short", name]))
}

fn ways(act: &str, end: &str) -> Value {
    json!([format!("git {act} --continue"), format!("git {act} {end}")])
}

/// Nothing here can be pressed.
#[track_caller]
fn assert_left_to_a_terminal(planted: &Planted) {
    let answer = stopped(planted);
    assert_eq!(answer["ready"], false);
    assert_eq!(answer["abort"], Value::Null);
    let before = Whole::of(planted);
    assert_eq!(asked(planted), json!({"state": "none"}));
    for file in answer["files"].as_array().unwrap() {
        let path = file["path"].as_str().unwrap();
        assert_eq!(
            choose(planted, path, Choice::Theirs),
            json!({"state": "changed"})
        );
    }
    assert_eq!(Whole::of(planted), before);
}

#[test]
fn a_rebase_names_where_it_goes_and_how_much_of_it_is_there() {
    let planted = commits("other-rebase", 2);
    planted.git(&["switch", "-q", "work"]);
    assert!(!planted.tries(&["rebase", "main"]));
    let answer = stopped(&planted);
    assert_eq!(answer["operation"], "rebase");
    assert_eq!(answer["from"], "work");
    assert_eq!(answer["commands"], ways("rebase", "--abort"));
    assert_eq!(answer["onlyList"], false);
    assert_eq!(answer["heads"], 0);
    assert_eq!(answer["files"][0]["path"], "a.txt");
    let main = short(&planted, "main");
    let here = |already: usize| json!({"name": "main", "commit": {"hash": main, "subject": "ours"}, "already": already});
    assert_eq!(answer["sides"]["here"], here(0));
    let applied = json!({
        "name": "work",
        "commit": {"hash": short(&planted, "work~1"), "subject": "work 1"},
        "undone": false,
    });
    assert_eq!(answer["sides"]["applied"], applied);
    assert_left_to_a_terminal(&planted);

    planted.write("a.txt", "one\nboth\nthree\n");
    planted.git(&["add", "a.txt"]);
    assert!(!planted.tries(&["rebase", "--continue"]));
    let answer = stopped(&planted);
    assert_eq!(answer["sides"]["here"], here(1));
    assert_eq!(answer["sides"]["applied"]["commit"]["subject"], "work 2");

    // Somebody moved the branch on in another worktree: nothing ends at that commit any more.
    let moved = planted.git(&["commit-tree", "-p", "main", "-m", "later", "main^{tree}"]);
    planted.git(&["update-ref", "refs/heads/main", &moved]);
    let here = json!({"name": null, "commit": {"hash": main, "subject": "ours"}, "already": 1});
    assert_eq!(stopped(&planted)["sides"]["here"], here);
}

/// Of two branches that end at one commit, the followed one is meant.
#[test]
fn a_rebase_names_the_branch_that_is_followed_first() {
    let planted = commits("other-followed", 1);
    planted.git(&["branch", "another", "main"]);
    planted.git(&["update-ref", "refs/remotes/origin/work", "main"]);
    planted.git(&["config", "remote.origin.url", "elsewhere"]);
    planted.git(&[
        "config",
        "remote.origin.fetch",
        "+refs/heads/*:refs/remotes/origin/*",
    ]);
    planted.git(&["config", "branch.work.remote", "origin"]);
    planted.git(&["config", "branch.work.merge", "refs/heads/work"]);
    planted.git(&["switch", "-q", "work"]);
    assert!(!planted.tries(&["rebase", "main"]));
    assert_eq!(stopped(&planted)["sides"]["here"]["name"], "origin/work");
}

#[test]
fn a_pick_inside_a_rebase_is_a_rebase() {
    let planted = commits("other-inside", 1);
    planted.git(&["branch", "picked", "work"]);
    planted.git(&["switch", "-qc", "moved", "main~1"]);
    planted.write("b.txt", "moved\n");
    planted.commit_all("moved");
    planted.git(&["config", "sequence.editor", "true"]);
    assert!(!planted.tries(&["rebase", "--exec", "git cherry-pick picked", "main"]));
    let answer = stopped(&planted);
    assert_eq!(answer["operation"], "rebase");
    assert_eq!(answer["commands"], ways("rebase", "--abort"));
    assert_left_to_a_terminal(&planted);
}

#[test]
fn mailed_patches_have_their_own_name() {
    let planted = commits("other-patches", 1);
    let mail = planted.git(&["format-patch", "-1", "--stdout", "work"]);
    let mail_file = planted.work.join(".git/one.mbox");
    fs::write(&mail_file, mail + "\n").unwrap();
    assert!(!planted.tries(&["am", ".git/one.mbox"]));
    let answer = stopped(&planted);
    assert_eq!(answer["operation"], "patches");
    assert_eq!(answer["commands"], ways("am", "--abort"));
    assert_eq!(answer["sides"], Value::Null);
    assert_left_to_a_terminal(&planted);
}

#[test]
fn a_pick_and_a_revert_name_the_branch_and_the_commit() {
    let planted = commits("other-pick", 1);
    assert!(!planted.tries(&["cherry-pick", "work"]));
    let answer = stopped(&planted);
    assert_eq!(answer["operation"], "cherry-pick");
    assert_eq!(answer["commands"], ways("cherry-pick", "--abort"));
    let work = short(&planted, "work");
    let main = json!({"hash": short(&planted, "main"), "subject": "ours"});
    let sides = |commit: Value, undone: bool| {
        json!({
            "here": {"name": "main", "commit": main, "already": 0},
            "applied": {"name": null, "commit": commit, "undone": undone},
        })
    };
    let commit = json!({"hash": work, "subject": "work 1"});
    assert_eq!(answer["sides"], sides(commit, false));
    assert_eq!(answer["from"], format!("{} work 1", work.as_str().unwrap()));
    assert_left_to_a_terminal(&planted);

    planted.git(&["cherry-pick", "--abort"]);
    planted.write("a.txt", "one\nlater\nthree\n");
    planted.commit_all("later");
    let main = json!({"hash": short(&planted, "main"), "subject": "later"});
    assert!(!planted.tries(&["revert", "--no-edit", "main~1"]));
    let answer = stopped(&planted);
    assert_eq!(answer["operation"], "revert");
    assert_eq!(answer["commands"], ways("revert", "--abort"));
    assert_eq!(answer["sides"]["here"]["commit"], main);
    assert_eq!(answer["sides"]["applied"]["undone"], true);
    assert_eq!(answer["sides"]["applied"]["commit"]["subject"], "ours");
    assert_left_to_a_terminal(&planted);
}

#[test]
fn a_list_that_waits_for_nothing_can_be_dropped() {
    let planted = commits("other-list", 2);
    assert!(!planted.tries(&["cherry-pick", "main..work"]));
    planted.write("a.txt", "one\nboth\nthree\n");
    planted.git(&["add", "a.txt"]);
    planted.git(&["commit", "-qm", "both"]);
    let answer = stopped(&planted);
    assert_eq!(answer["operation"], "cherry-pick");
    assert_eq!(answer["onlyList"], true);
    assert_eq!(answer["commands"], ways("cherry-pick", "--quit"));
    assert_eq!(answer["sides"], Value::Null);
    assert_eq!(answer["files"], json!([]));
    assert_left_to_a_terminal(&planted);
}

#[test]
fn a_bisect_has_one_command() {
    let planted = commits("other-bisect", 3);
    planted.git(&["switch", "-q", "work"]);
    planted.git(&["bisect", "start", "work", "work~3"]);
    let answer = stopped(&planted);
    assert_eq!(answer["operation"], "bisect");
    assert_eq!(answer["commands"], json!(["git bisect reset"]));
    assert_left_to_a_terminal(&planted);
}

/// Files in conflict and no act: the list of changed files says so by itself.
#[test]
fn a_squash_in_conflict_is_no_unfinished_act() {
    let planted = commits("other-squash", 1);
    assert!(!planted.tries(&["merge", "--squash", "work"]));
    assert_eq!(
        planted.git(&["diff", "--name-only", "--diff-filter=U"]),
        "a.txt"
    );
    assert_eq!(stopped(&planted), Value::Null);
}

#[test]
fn a_merge_of_two_branches_at_once_can_be_finished_and_not_aborted() {
    let planted = Planted::new("other-octopus", &[("a.txt", COMMON)]);
    for name in ["first", "second"] {
        planted.git(&["switch", "-qc", name, "main"]);
        planted.write(&format!("{name}.txt"), "one\n");
        planted.commit_all(name);
    }
    planted.git(&["switch", "-q", "main"]);
    planted.write("own.txt", "own\n");
    planted.commit_all("own");
    planted.git(&["merge", "--no-commit", "first", "second"]);
    let answer = stopped(&planted);
    assert_eq!(answer["heads"], 2);
    assert_eq!(answer["from"], "first, second");
    assert_eq!(answer["clean"], 2);
    assert_eq!(answer["ready"], true);
    assert_eq!(answer["abort"], "severalHeads");
    let before = Whole::of(&planted);
    let command = "git merge --abort";
    assert_eq!(
        asked(&planted),
        json!({"state": "severalHeads", "command": command})
    );
    let pressed = git_merge_abort(planted.vault(), String::new()).unwrap();
    assert_eq!(pressed, Some(GitAbortAnswer::Changed));
    assert_eq!(Whole::of(&planted), before);
}
