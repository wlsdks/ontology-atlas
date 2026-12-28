//! What a task shows after another one, or it itself, came into the main branch.

use std::path::Path;

use task_changes::{Extent, Landed, Worktree};

use crate::shop::{Shop, commit, git, names, of, write};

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
            let changes = shop.changes("task");
            assert_eq!(names(&changes), ["mine.ts"], "{case}");
            assert_eq!(changes.total.extent, Extent::Whole, "{case}");

            merges(&task, "main");
            let case = format!("{case}, and the task merges main");
            let changes = shop.changes("task");
            assert_eq!(names(&changes), ["mine.ts"], "{case}");
            assert_eq!(changes.total.extent, Extent::Whole, "{case}");
        }
    }
}

/// What the task does with its own commits before it lands.
#[derive(Debug, Clone, Copy)]
enum Rewrites {
    Nothing,
    Amends,
    ResetsAndCommits,
    RebasesItsOwn,
    RenamesTheBranch,
}

const REWRITES: [Rewrites; 4] = [
    Rewrites::Amends,
    Rewrites::ResetsAndCommits,
    Rewrites::RebasesItsOwn,
    Rewrites::RenamesTheBranch,
];

/// With `a1.ts` and `a2.ts` before it. Returns the name the branch has then.
fn rewrites(task: &Path, how: Rewrites) -> &'static str {
    commits(task, "a1.ts");
    commits(task, "a2.ts");
    match how {
        Rewrites::Nothing => {}
        Rewrites::Amends => {
            git(task, &["commit", "-q", "--amend", "-m", "again"]);
        }
        Rewrites::ResetsAndCommits => {
            git(task, &["reset", "-q", "--soft", "HEAD~1"]);
            commit(task, "again");
        }
        Rewrites::RebasesItsOwn => {
            git(task, &["rebase", "-q", "--force-rebase", "HEAD~2"]);
        }
        Rewrites::RenamesTheBranch => {
            git(task, &["branch", "-m", "renamed"]);
            return "renamed";
        }
    }
    "task"
}

#[test]
fn a_task_that_landed_keeps_its_files() {
    let taken = TAKINGS.map(|taking| (taking, Rewrites::Nothing));
    let rewritten = REWRITES.map(|rewrite| (Takes::MergesOnce, rewrite));
    for landing in LANDINGS {
        for (taking, rewrite) in taken.into_iter().chain(rewritten) {
            let mut shop = Shop::new();
            let task = shop.start("task");
            takes_in(&shop, &task, taking);
            let branch = rewrites(&task, rewrite);
            lands(&shop, &task, branch, landing);
            let case = format!("{taking:?}, {rewrite:?}, then it lands {landing:?}");
            let changes = shop.changes("task");
            assert_eq!(names(&changes), ["a1.ts", "a2.ts", "mine.ts"], "{case}");
            // Main was moved to the task's commit, so it has its earlier ones through the task alone.
            let extent = match landing {
                Lands::ByFastForward => Extent::AtLeast,
                Lands::ByMergeCommit | Lands::Squashed | Lands::Rebased => Extent::Whole,
            };
            assert_eq!(changes.total.extent, extent, "{case}");
            let landed = match landing {
                Lands::ByFastForward | Lands::ByMergeCommit => Landed::Whole,
                Lands::Squashed | Lands::Rebased => Landed::NotSeen,
            };
            assert_eq!(changes.landed, landed, "{case}");
        }
    }
}

#[test]
fn what_another_branch_took_from_main_is_not_the_tasks() {
    let mut shop = Shop::new();
    let [helper, other, task] = ["helper", "other", "task"].map(|name| shop.start(name));
    commits(&shop.main(), "of-main.ts");
    commits(&helper, "helper.ts");
    merges(&helper, "main");
    commits(&task, "mine.ts");
    merges(&task, "helper");
    commits(&other, "other.ts");
    lands(&shop, &other, "other", Lands::ByFastForward);
    let changes = shop.changes("task");
    assert_eq!(names(&changes), ["helper.ts", "mine.ts"]);
    assert_eq!(changes.total.extent, Extent::Whole);
}

/// The helper's work may have come into main by itself as well.
#[test]
fn a_helper_that_landed_with_the_task_is_left_out_and_the_total_says_so() {
    let mut shop = Shop::new();
    let [helper, task] = ["helper", "task"].map(|name| shop.start(name));
    commits(&helper, "helper.ts");
    commits(&task, "mine.ts");
    merges(&task, "helper");
    lands(&shop, &task, "task", Lands::ByMergeCommit);
    let changes = shop.changes("task");
    assert_eq!(names(&changes), ["mine.ts"]);
    assert_eq!(changes.total.extent, Extent::AtLeast);
}

#[test]
fn work_that_landed_and_came_back_with_main_is_missing_from_the_total() {
    let mut shop = Shop::new();
    let task = shop.start("task");
    commits(&task, "landed.ts");
    lands(&shop, &task, "task", Lands::ByMergeCommit);
    merges(&task, "main");
    assert_eq!(shop.changes("task").landed, Landed::Whole);
    commits(&task, "mine.ts");
    let changes = shop.changes("task");
    assert_eq!(changes.landed, Landed::Partly);
    assert_eq!(names(&changes), ["mine.ts"]);
    assert_eq!(changes.total.extent, Extent::AtLeast);
}

#[test]
fn a_task_without_a_commit_of_its_own_did_not_land() {
    let mut shop = Shop::new();
    let task = shop.start("task");
    write(&task, "mine.ts", "mine\n");
    assert_eq!(shop.changes("task").landed, Landed::NotSeen);
    commits(&shop.main(), "main-1.ts");
    git(&task, &["merge", "-q", "--ff-only", "main"]);
    let changes = shop.changes("task");
    assert_eq!(changes.landed, Landed::NotSeen, "main's commits are main's");
}

/// The log of the second branch begins at the task's own commit, which is no start of the task.
#[test]
fn a_task_that_went_on_in_a_second_branch_did_not_land_by_that() {
    let mut shop = Shop::new();
    let folder = shop.start("task");
    commits(&folder, "mine.ts");
    git(&folder, &["switch", "-q", "-c", "second"]);
    let worktree = Worktree {
        folder: folder.clone(),
        began_at: None,
        counted_from: None,
    };
    shop.ask("task", Ok(worktree));
    let changes = shop.changes("task");
    assert_eq!(changes.landed, Landed::NotSeen);
    assert_eq!(names(&changes), ["mine.ts"]);

    lands(&shop, &folder, "second", Lands::ByMergeCommit);
    assert_eq!(shop.changes("task").landed, Landed::Whole);
}

#[test]
fn a_work_in_the_folder_of_the_repository_is_counted_from_the_commit_it_names() {
    let mut shop = Shop::new();
    let main = shop.main();
    commits(&main, "before.ts");
    let start = git(&main, &["rev-parse", "HEAD"]);
    commits(&main, "mine.ts");
    write(&main, "next.ts", "next\n");
    let mut work = Worktree {
        folder: main,
        began_at: Some(start.clone()),
        counted_from: None,
    };
    shop.ask("task", Ok(work.clone()));
    let logs_alone = of(&shop.read(), "task").map(|changes| names(&changes).join(" "));
    assert_ne!(logs_alone, Ok("mine.ts next.ts".to_string()));

    work.counted_from = Some(start);
    shop.ask("task", Ok(work));
    assert_eq!(names(&shop.changes("task")), ["mine.ts", "next.ts"]);
}

#[test]
fn main_s_commits_that_a_rebase_copied_are_not_the_tasks() {
    let mut shop = Shop::new();
    let task = shop.start("task");
    commits(&task, "mine.ts");
    commits(&shop.main(), "main-1.ts");
    merges(&task, "main");
    git(&task, &["rebase", "-q", "--force-rebase", "HEAD~2"]);
    let changes = shop.changes("task");
    assert_eq!(names(&changes), ["mine.ts"]);
    assert_eq!(changes.total.extent, Extent::Whole);

    // Taking a merge back leaves nothing of it either.
    let task = shop.start("takes-back");
    commits(&task, "mine.ts");
    commits(&shop.main(), "main-2.ts");
    merges(&task, "main");
    git(&task, &["reset", "-q", "--hard", "HEAD~1"]);
    assert_eq!(names(&shop.changes("takes-back")), ["mine.ts"]);
}

#[test]
fn a_task_begun_on_work_that_did_not_land_is_counted_from_there() {
    let mut shop = Shop::new();
    let other = shop.start("other");
    commits(&other, "other.ts");
    let task = shop.start_on("task", "other");
    commits(&task, "mine.ts");
    assert_eq!(names(&shop.changes("task")), ["mine.ts"]);

    // The log of the branch tells it too.
    let folder = task;
    let began_at = None;
    shop.ask(
        "task",
        Ok(Worktree {
            folder,
            began_at,
            counted_from: None,
        }),
    );
    let changes = shop.changes("task");
    assert_eq!(names(&changes), ["mine.ts"]);
    assert_eq!(changes.total.extent, Extent::Whole);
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
fn without_its_logs_a_task_shows_too_little_and_never_another_s_work() {
    let mut shop = Shop::new();
    let other = shop.start("other");
    let task = shop.start("task");
    commits(&other, "other.ts");
    takes_in(&shop, &task, Takes::Rebases);
    lands(&shop, &other, "other", Lands::ByFastForward);
    let kept = shop.main().join(".git");
    std::fs::remove_file(kept.join("logs/refs/heads/task")).unwrap();
    std::fs::remove_file(kept.join("worktrees/task/logs/HEAD")).unwrap();
    let changes = shop.changes("task");
    assert_eq!(names(&changes), ["mine.ts"]);
    assert_eq!(changes.total.extent, Extent::AtLeast);

    lands(&shop, &task, "task", Lands::ByMergeCommit);
    let changes = shop.changes("task");
    assert_eq!(names(&changes), [""; 0]);
    assert_eq!(changes.total.extent, Extent::AtLeast);
}
