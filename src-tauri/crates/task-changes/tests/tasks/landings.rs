//! What a task shows after another one, or it itself, came into the main branch.

use std::path::Path;

use crate::shop::{Shop, commit, git, names, write};

/// How a branch comes into main.
#[derive(Debug, Clone, Copy)]
enum Lands {
    ByFastForward,
    ByMergeCommit,
    Squashed,
    Rebased,
}

const LANDINGS: [Lands; 4] = [
    Lands::ByFastForward,
    Lands::ByMergeCommit,
    Lands::Squashed,
    Lands::Rebased,
];

/// How the task takes in what main has.
#[derive(Debug, Clone, Copy)]
enum Takes {
    Nothing,
    MergesOnce,
    MergesTwice,
    /// Before it has a commit of its own, so that no merge commit is made.
    FastForwards,
    Rebases,
    PullsWithRebase,
}

const TAKINGS: [Takes; 6] = [
    Takes::Nothing,
    Takes::MergesOnce,
    Takes::MergesTwice,
    Takes::FastForwards,
    Takes::Rebases,
    Takes::PullsWithRebase,
];

fn commits(folder: &Path, name: &str) {
    write(folder, name, &format!("{name}\n"));
    commit(folder, name);
}

fn merges(folder: &Path, branch: &str) {
    git(folder, &["merge", "-q", "--no-edit", branch]);
}

/// A task with `mine.ts`, while main gets `main-1.ts` and `main-2.ts`.
fn takes_in(shop: &Shop, task: &Path, how: Takes) {
    let main = shop.main();
    if !matches!(how, Takes::FastForwards) {
        commits(task, "mine.ts");
    }
    commits(&main, "main-1.ts");
    if matches!(how, Takes::MergesTwice) {
        merges(task, "main");
    }
    commits(&main, "main-2.ts");
    match how {
        Takes::Nothing => {}
        Takes::MergesOnce | Takes::MergesTwice => merges(task, "main"),
        Takes::FastForwards => {
            merges(task, "main");
            commits(task, "mine.ts");
        }
        Takes::Rebases => {
            git(task, &["rebase", "-q", "main"]);
        }
        Takes::PullsWithRebase => {
            git(task, &["pull", "-q", "--rebase", ".", "main"]);
        }
    }
}

/// `branch` stands in the worktree `task`. For a fast-forward it has merged main, as Git asks.
fn lands(shop: &Shop, task: &Path, branch: &str, how: Lands) {
    let main = shop.main();
    match how {
        Lands::ByFastForward => {
            merges(task, "main");
            git(&main, &["merge", "-q", "--ff-only", branch]);
        }
        Lands::ByMergeCommit => {
            git(&main, &["merge", "-q", "--no-ff", "--no-edit", branch]);
        }
        Lands::Squashed => {
            git(&main, &["merge", "-q", "--squash", branch]);
            git(&main, &["commit", "-qm", "squashed"]);
        }
        Lands::Rebased => {
            let made = git(
                &main,
                &[
                    "rev-list",
                    "--reverse",
                    "--no-merges",
                    &format!("main..{branch}"),
                ],
            );
            let made: Vec<&str> = made.lines().collect();
            // Else a commit put on its own parent is the same commit.
            commits(&main, "main-3.ts");
            git(&main, &[&["cherry-pick"], made.as_slice()].concat());
        }
    }
}

#[test]
fn another_task_that_lands_leaves_a_task_with_its_own_files() {
    for landing in LANDINGS {
        for taking in TAKINGS {
            let mut shop = Shop::new();
            let other = shop.start("other");
            let task = shop.start("task");
            commits(&other, "other.ts");
            takes_in(&shop, &task, taking);
            lands(&shop, &other, "other", landing);
            let case = format!("{taking:?}, then another lands {landing:?}");
            assert_eq!(names(&shop.changes("task")), ["mine.ts"], "{case}");

            merges(&task, "main");
            let case = format!("{case}, and the task merges main");
            assert_eq!(names(&shop.changes("task")), ["mine.ts"], "{case}");
        }
    }
}

#[test]
fn a_task_that_landed_keeps_its_files_unless_main_moved_to_its_own_commit() {
    for landing in LANDINGS {
        for taking in TAKINGS {
            let mut shop = Shop::new();
            let task = shop.start("task");
            takes_in(&shop, &task, taking);
            lands(&shop, &task, "task", landing);
            let shown: &[&str] = match landing {
                Lands::ByFastForward => &[],
                Lands::ByMergeCommit | Lands::Squashed | Lands::Rebased => &["mine.ts"],
            };
            let case = format!("{taking:?}, then it lands {landing:?}");
            assert_eq!(names(&shop.changes("task")), shown, "{case}");
        }
    }
}

/// Main has the commits of the first task and those of the task itself has, and neither has the other.
#[test]
fn a_task_begun_on_another_or_merged_with_it_leaves_that_one_s_files_out() {
    let mut shop = Shop::new();
    let other = shop.start("other");
    commits(&other, "other.ts");
    let task = shop.start("task");
    merges(&task, "other");
    takes_in(&shop, &task, Takes::MergesOnce);
    lands(&shop, &other, "other", Lands::ByMergeCommit);
    assert_eq!(names(&shop.changes("task")), ["mine.ts"]);
}

#[test]
fn without_the_list_of_its_moves_a_task_shows_too_little_and_never_another_s_work() {
    let mut shop = Shop::new();
    let other = shop.start("other");
    let task = shop.start("task");
    commits(&other, "other.ts");
    takes_in(&shop, &task, Takes::Rebases);
    lands(&shop, &other, "other", Lands::ByFastForward);
    std::fs::remove_file(shop.main().join(".git/logs/refs/heads/task")).unwrap();
    assert_eq!(names(&shop.changes("task")), ["mine.ts"]);

    lands(&shop, &task, "task", Lands::ByMergeCommit);
    assert_eq!(names(&shop.changes("task")), [""; 0]);
}
