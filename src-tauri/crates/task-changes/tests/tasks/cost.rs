//! What a question costs, and what it says when it may not cost more.

use std::fs;
use std::sync::Arc;
use std::thread::sleep;
use std::time::Duration;

use crate::shop::{Shop, commit, file, git, lines, names, of, ten_lines, total, write};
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
    let [helper, task] = ["helper", "task"].map(|name| shop.start(name));
    write(&helper, "helper.ts", "a\n");
    commit(&helper, "helper");
    git(&task, &["merge", "-q", "helper"]);
    write(&task, "mine.ts", "a\n");
    commit(&task, "mine");
    sleep(SETTLED);
    let mut kept = Kept::default();
    let before = of(&shop.read_again(&mut kept), "task").unwrap();
    // `main` takes the helper's branch as it is, so nothing in the worktree moves.
    git(&shop.main(), &["merge", "-q", "--ff-only", "helper"]);
    let after = of(&shop.read_again(&mut kept), "task").unwrap();
    assert_eq!(names(&before), ["helper.ts", "mine.ts"]);
    assert_eq!(names(&after), ["mine.ts"]);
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
fn past_the_most_bytes_a_file_is_counted_and_says_that_its_lines_are_not() {
    let mut shop = Shop::new();
    let task = shop.start("task");
    write(&task, "a.ts", "one\n");
    write(&task, "b.ts", "one and more\n");
    shop.limits.bytes_of_new_files = 8;
    let changes = shop.changes("task");
    assert_eq!(lines(&changes, "a.ts"), "+1 -0");
    assert_eq!(lines(&changes, "b.ts"), "NotCounted { why: TooLarge }");
    assert_eq!(total(&changes), (2, 1, 0));
    assert_eq!(changes.total.extent, Extent::Whole);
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

#[test]
fn a_read_leaves_the_index_to_whoever_works_there() {
    let mut shop = Shop::new();
    let task = shop.start("task");
    write(&task, "src/cart.ts", "mine\n");
    git(&task, &["rm", "-q", "--cached", "README.md"]);
    write(&task, "new.ts", "one\n");
    let index = shop.main().join(".git/worktrees/task/index");
    let now = || {
        let changed_at = fs::metadata(&index).unwrap().modified().unwrap();
        (fs::read(&index).unwrap(), changed_at)
    };
    sleep(SETTLED);
    // The same text again, which Git finds out by reading it.
    write(&task, "src/pay.ts", &ten_lines("src/pay.ts"));
    // One the index calls gone, compared by itself.
    write(&task, "README.md", &ten_lines("README.md"));
    let before = now();
    let changes = shop.changes("task");
    assert_eq!(names(&changes), ["new.ts", "src/cart.ts"]);
    assert_eq!(changes.total.extent, Extent::Whole);
    assert!(before == now(), "the read wrote the index");
}

#[cfg(unix)]
#[test]
fn a_file_made_a_program_is_changed_without_a_line() {
    use std::os::unix::fs::PermissionsExt;

    let mut shop = Shop::new();
    let task = shop.start("task");
    let program = fs::Permissions::from_mode(0o755);
    fs::set_permissions(task.join("src/pay.ts"), program).unwrap();
    let changes = shop.changes("task");
    assert_eq!(names(&changes), ["src/pay.ts"]);
    assert_eq!(lines(&changes, "src/pay.ts"), "+0 -0");
}

/// A `git` that takes too long for the comparison and for the names of new files while `slow` stands
/// beside it.
#[cfg(unix)]
#[test]
fn what_ran_out_of_time_is_read_again() {
    use std::os::unix::fs::PermissionsExt;

    for held_up in ["--numstat", "--untracked-files=all"] {
        let mut shop = Shop::new();
        let task = shop.start("task");
        // Without a new file, both answers of `git status` are the same.
        write(&task, "src/pay.ts", "one\n");
        let programs = shop.root.join("programs");
        let real = std::env::split_paths(&std::env::var_os("PATH").unwrap())
            .map(|folder| folder.join("git"))
            .find(|program| program.is_file())
            .unwrap();
        let script = format!(
            "#!/bin/sh\ncase \"$*\" in *{held_up}*) [ -e '{}/slow' ] && exec /bin/sleep 20 ;; esac\n\
             exec '{}' \"$@\"\n",
            programs.display(),
            real.display()
        );
        write(&programs, "git", &script);
        fs::set_permissions(programs.join("git"), fs::Permissions::from_mode(0o755)).unwrap();
        write(&programs, "slow", "");
        shop.with_variable("PATH", &programs);
        shop.limits.each_run = Duration::from_secs(4);
        shop.limits.whole_question = Duration::from_secs(60);
        sleep(SETTLED);

        let mut kept = Kept::default();
        let late = of(&shop.read_again(&mut kept), "task").unwrap();
        if held_up == "--numstat" {
            assert_eq!(
                lines(&late, "src/pay.ts"),
                "NotCounted { why: Late }",
                "{held_up}"
            );
        } else {
            assert_eq!(late.total.extent, Extent::AtLeast, "{held_up}");
        }
        fs::remove_file(programs.join("slow")).unwrap();
        let whole = of(&shop.read_again(&mut kept), "task").unwrap();
        assert_eq!(whole.total.extent, Extent::Whole, "{held_up}");
        assert_eq!(total(&whole), (1, 1, 10), "{held_up}");
    }
}
