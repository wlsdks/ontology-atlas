//! A commit that a hook refuses, that cannot be signed or named, or that the person stops: the
//! index is as before, and Git works on in a terminal.

use super::hooks::wait_for;
use super::*;
use crate::git::repo::find_repo_root;
use crate::git::repository_commit::running::{Doing, Part};
use crate::git::test_support::Scratch;
use crate::git::test_support::presses::a_turn;
use tauri::async_runtime::block_on;

pub(super) fn an_edit_and_a_new_file(label: &str) -> Planted {
    let planted = Planted::with_a_name(label, &[("a.txt", "one\n"), ("b.txt", "one\n")]);
    planted.write("a.txt", "two\n");
    planted.write("b.txt", "staged\n");
    planted.git(&["add", "b.txt"]);
    planted.write("b.txt", "two\n");
    planted.write("new.txt", "new\n");
    planted
}

/// A plain commit in a terminal goes on as if nothing had been pressed.
#[track_caller]
fn git_works_on(planted: &Planted) {
    for hook in ["pre-commit", "commit-msg", "post-commit"] {
        planted.write(&format!(".git/hooks/{hook}"), "#!/bin/sh\n");
    }
    planted.git(&["commit", "-qm", "by hand"]);
    assert_eq!(planted.last_commit(), ["M b.txt"]);
    assert_eq!(planted.git(&["show", "HEAD:b.txt"]), "staged");
}

#[test]
fn a_hook_that_refuses_leaves_the_index_and_shows_its_last_lines() {
    let planted = an_edit_and_a_new_file("commit-hook-refuses");
    let shown = planted.shown(&["a.txt", "new.txt"]);
    let hook = "i=0; while [ $i -lt 20 ]; do i=$((i+1)); echo \"line $i\"; done; echo 'error: no' >&2; exit 1";
    planted.hook("pre-commit", hook);
    let mut output: Vec<String> = (10..=20).map(|line| format!("line {line}")).collect();
    output.push("error: no".to_string());
    let refused = json!({ "state": "refused", "by": "hook", "output": output, "stillStaged": [] });
    planted.refuses(refused, || planted.press(shown.clone()));

    planted.hook("pre-commit", "exit 0");
    planted.hook("commit-msg", "echo 'say why' >&2; exit 1");
    let refused =
        json!({ "state": "refused", "by": "hook", "output": ["say why"], "stillStaged": [] });
    planted.refuses(refused, || planted.press(shown));
    git_works_on(&planted);
}

#[test]
fn a_commit_that_cannot_be_signed_says_so() {
    let planted = an_edit_and_a_new_file("commit-unsigned");
    let shown = planted.shown(&["a.txt", "new.txt"]);
    planted.git(&["config", "commit.gpgsign", "true"]);
    planted.git(&["config", "gpg.format", "ssh"]);
    planted.git(&["config", "user.signingkey", "/no/such/key"]);
    let before = planted.records();
    let answer = planted.press(shown);
    assert_eq!(answer["state"], "refused");
    assert_eq!(answer["by"], "signing");
    assert_eq!(planted.records(), before);
    planted.git(&["config", "commit.gpgsign", "false"]);
    git_works_on(&planted);
}

/// Of all runs only a commit starts such a program, so no other one may be asked as if it did not.
#[test]
fn a_commit_that_the_repositorys_own_program_cannot_sign_says_so() {
    let planted = an_edit_and_a_new_file("commit-unsigned-own-program");
    let shown = planted.shown(&["a.txt", "new.txt"]);
    planted.git(&["config", "commit.gpgsign", "true"]);
    planted.git(&["config", "gpg.program", "/no/such/program"]);
    let before = planted.records();
    let answer = planted.press(shown);
    assert_eq!(answer["by"], "signing", "{answer}");
    assert_eq!(planted.records(), before);
}

/// The answer of `press` where the person of this computer has no Git settings of their own.
pub(super) fn without_own_settings(press: impl FnOnce() -> Value) -> Value {
    let folder = crate::test_folder::TestFolder::new("commit-no-own-config");
    let path = std::env::var("PATH").unwrap();
    let git =
        format!("GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 PATH='{path}' exec git \"$@\"");
    crate::test_program::write_stand_in(&folder.join("git"), &git);
    let own_git = crate::test_git::stand_in::install(&folder, Duration::from_mins(1));
    let answer = press();
    drop(own_git);
    answer
}

/// `Planted` gives its own Git a name in the environment, and the command has the person's.
#[test]
fn a_commit_without_a_whole_name_is_not_made_up() {
    let planted = an_edit_and_a_new_file("commit-no-name");
    let shown = planted.shown(&["a.txt", "new.txt"]);
    for missing in ["user.email", "user.name"] {
        planted.set_a_name();
        planted.git(&["config", "--unset-all", missing]);
        planted.refuses(json!({ "state": "noIdentity" }), || {
            without_own_settings(|| planted.press(shown.clone()))
        });
    }
}

/// Presses Stop once `ready` stands, and answers what the commit came to.
pub(super) fn press_and_stop(planted: &Planted, shown: Vec<FileChosen>, ready: &str) -> Value {
    let (ready, vault) = (planted.work.join(ready), planted.vault());
    std::thread::scope(|scope| {
        scope.spawn(|| {
            wait_for(&ready);
            assert_eq!(block_on(git_commit_stop(vault)), Ok(true));
        });
        planted.press(shown)
    })
}

#[test]
fn a_commit_stopped_in_a_hook_is_not_made_and_the_hook_ends() {
    let planted = an_edit_and_a_new_file("commit-stopped");
    let shown = planted.shown(&["a.txt", "new.txt"]);
    planted.hook("pre-commit", "echo $$ > .git/hook-pid; exec sleep 60");
    let before = planted.records();
    let answer = press_and_stop(&planted, shown, ".git/hook-pid");
    assert_eq!(answer, json!({ "state": "stopped", "stillStaged": [] }));
    assert_eq!(planted.records(), before);
    git_works_on(&planted);
    assert_eq!(
        block_on(git_commit_stop(planted.vault())),
        Ok(false),
        "nothing runs any more"
    );
}

#[test]
fn a_commit_stopped_after_it_was_made_says_that_it_stands() {
    let planted = an_edit_and_a_new_file("commit-stopped-late");
    let shown = planted.shown(&["a.txt", "new.txt"]);
    planted.hook("post-commit", "echo $$ > .git/hook-pid; exec sleep 60");
    let answer = press_and_stop(&planted, shown, ".git/hook-pid");
    assert_eq!(answer["state"], "committed", "{answer}");
    assert_eq!(answer["stopped"], true);
    assert_eq!(answer["alsoHeld"], json!([]));
    assert_eq!(planted.last_commit(), ["M a.txt", "A new.txt"]);
    assert_eq!(planted.locks(), [""; 0]);
    git_works_on(&planted);
}

#[test]
fn a_second_press_while_one_runs_makes_no_second_commit() {
    let planted = an_edit_and_a_new_file("commit-twice");
    let shown = planted.shown(&["a.txt"]);
    let hook = format!("touch .git/hook-runs; {}", Scratch::until(".git/go-on"));
    planted.hook("pre-commit", &hook);
    let (work, vault) = (planted.work.as_path(), planted.vault());
    let (first, second) = std::thread::scope(|scope| {
        let second = scope.spawn(|| {
            wait_for(&work.join(".git/hook-runs"));
            press_in(vault, Some("main"), "again", shown.clone())
        });
        scope.spawn(|| {
            wait_for(&work.join(".git/hook-runs"));
            fs::write(work.join(".git/go-on"), "").unwrap();
        });
        let first = planted.press(shown.clone());
        (first, second.join().unwrap())
    });
    assert_only_what_was_chosen(&planted, &first, 1);
    assert_eq!(second, json!({ "state": "changed", "paths": ["a.txt"] }));
    assert_eq!(planted.git(&["rev-list", "--count", "HEAD"]), "2");
}

#[test]
fn stop_ends_a_commit_that_still_waits_for_its_turn() {
    let planted = an_edit_and_a_new_file("commit-stopped-in-line");
    let shown = planted.shown(&["a.txt"]);
    let before = planted.records();
    let waiting = Running::start(
        Doing::Commit,
        Part::Work,
        find_repo_root(&planted.work).unwrap().unwrap(),
    );
    assert_eq!(block_on(git_commit_stop(planted.vault())), Ok(true));
    let written = ("Say what changed", None);
    let answer = commit_chosen(&a_turn(), &waiting, written, Some("main"), &shown);
    assert_eq!(answer, Ok(stopped(Vec::new())));
    assert_eq!(planted.records(), before);
}

/// The first of two names is known by the time Git fails at the second.
#[test]
fn an_add_that_fails_for_one_of_two_names_leaves_neither() {
    let planted = an_edit_and_a_new_file("commit-add-fails");
    planted.write("other.txt", "new\n");
    let shown = planted.shown(&["new.txt", "other.txt"]);
    let folder = crate::test_folder::TestFolder::new("commit-add-stand-in");
    let path = std::env::var("PATH").unwrap();
    let git = format!(
        "case \" $* \" in *' add -N '*) PATH='{path}'; cd '{}'; git add -N new.txt; \
         echo 'error: other.txt: no' >&2; exit 1;; esac\nPATH='{path}' exec git \"$@\"",
        planted.vault()
    );
    crate::test_program::write_stand_in(&folder.join("git"), &git);
    let refused = json!({
        "state": "refused",
        "by": "git",
        "output": ["error: other.txt: no"],
        "stillStaged": [],
    });
    planted.refuses(refused, || {
        let own_git = crate::test_git::stand_in::install(&folder, Duration::from_mins(1));
        let answer = planted.press(shown);
        drop(own_git);
        answer
    });
}
