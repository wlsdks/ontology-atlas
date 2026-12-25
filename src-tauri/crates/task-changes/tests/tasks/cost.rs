//! What a question costs, and what it says when it may not cost more.

use std::sync::Arc;
use std::thread::sleep;
use std::time::Duration;

use crate::shop::{Shop, commit, file, git, lines, names, of, total, write};
use task_changes::{Extent, Kept, NotRead};

/// Long enough that a second write cannot share the time of the first.
const SETTLED: Duration = Duration::from_millis(2100);

#[test]
fn a_worktree_that_did_not_change_is_not_compared_again() {
    let mut shop = Shop::new();
    let [one, other] = ["one", "other"].map(|task| shop.start(task));
    write(&one, "new.ts", "a\n");
    write(&other, "src/pay.ts", "a\n");
    sleep(SETTLED);
    let mut kept = Kept::default();
    let first = shop.read_again(&mut kept);
    let again = shop.read_again(&mut kept);
    for task in ["one", "other"] {
        let (first, again) = (of(&first, task).unwrap(), of(&again, task).unwrap());
        assert!(Arc::ptr_eq(&first, &again), "{task} was compared again");
    }
    assert!(again.git_runs < first.git_runs);

    // The same size, so its time alone tells.
    write(&one, "new.ts", "b\n");
    write(&other, "src/pay.ts", "a\nb\n");
    let after = shop.read_again(&mut kept);
    let was = file(&of(&again, "one").unwrap(), "new.ts").changed_at;
    assert_ne!(file(&of(&after, "one").unwrap(), "new.ts").changed_at, was);
    let edited = of(&after, "other").unwrap();
    assert_eq!(lines(&edited, "src/pay.ts"), "+2 -10");
}

#[test]
fn a_commit_and_a_moved_main_are_seen() {
    let mut shop = Shop::new();
    let task = shop.start("task");
    write(&task, "mine.ts", "a\n");
    commit(&task, "mine");
    sleep(SETTLED);
    let mut kept = Kept::default();
    let before = of(&shop.read_again(&mut kept), "task").unwrap();
    // `main` takes the branch as it is, so nothing in the worktree moves.
    git(&shop.main(), &["merge", "-q", "--ff-only", "task"]);
    let after = of(&shop.read_again(&mut kept), "task").unwrap();
    assert_eq!(names(&before), ["mine.ts"]);
    assert_eq!(names(&after), [""; 0]);
}

#[test]
fn past_the_most_files_it_says_at_least() {
    let mut shop = Shop::new();
    let task = shop.start("task");
    for name in ["a.ts", "b.ts", "c.ts", "d.ts"] {
        write(&task, name, "one\n");
    }
    shop.limits.files = 3;
    let changes = shop.changes("task");
    assert_eq!(names(&changes), ["a.ts", "b.ts", "c.ts"]);
    assert_eq!(total(&changes), (4, 3, 0));
    assert_eq!(changes.total.extent, Extent::AtLeast);
}

#[test]
fn past_the_most_bytes_the_lines_are_at_least() {
    let mut shop = Shop::new();
    let task = shop.start("task");
    write(&task, "a.ts", "one\n");
    write(&task, "b.ts", "one and more\n");
    shop.limits.bytes_of_new_files = 8;
    let changes = shop.changes("task");
    assert_eq!(lines(&changes, "a.ts"), "+1 -0");
    assert_eq!(lines(&changes, "b.ts"), "NotCounted { why: TooLarge }");
    assert_eq!(changes.total.extent, Extent::AtLeast);
}

#[test]
fn a_question_out_of_time_says_so() {
    let mut shop = Shop::new();
    shop.start("task");
    shop.limits.whole_question = Duration::ZERO;
    let outcome = shop.read();
    assert_eq!(of(&outcome, "task"), Err(NotRead::Late));
    assert_eq!(outcome.git_runs, 0);
}
