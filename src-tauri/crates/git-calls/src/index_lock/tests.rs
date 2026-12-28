use super::*;
use crate::repo::unfinished;
use crate::test_support::Scratch;

fn index_of(scratch: &Scratch) -> PathBuf {
    scratch.work.join(".git/index")
}

fn staged(scratch: &Scratch) -> String {
    scratch.git(&["ls-files"])
}

fn write(scratch: &Scratch, name: &str) {
    fs::write(scratch.work.join(name), "text\n").unwrap();
}

/// The step stages `b.md` in its copy, where `is_done`.
fn begun(label: &str, is_done: bool) -> (Scratch, IndexLock) {
    let scratch = Scratch::new(label);
    write(&scratch, "b.md");
    write(&scratch, "c.md");
    let lock = IndexLock::with_copy(&index_of(&scratch), LONGEST_READ).unwrap();
    if is_done {
        let turn = crate::test_git::a_turn();
        let added = lock.change(&turn, &scratch.work, &["add", "b.md"]);
        assert!(added.unwrap().success());
    }
    (scratch, lock)
}

/// As where Atlas is killed: nobody holds the owner's file, and nothing is cleared.
fn cut_off(lock: IndexLock) {
    lock.owner.unlock().unwrap();
    std::mem::forget(lock);
}

/// What is left beside the index of the lock.
fn left(scratch: &Scratch) -> Vec<String> {
    let entries = fs::read_dir(scratch.work.join(".git")).unwrap();
    let names = entries.map(|it| it.unwrap().file_name().to_string_lossy().into_owned());
    names
        .filter(|name| name.starts_with(PREFIX) || name == "index.lock")
        .collect()
}

#[test]
fn a_step_that_ends_leaves_the_index_alone_or_new_and_no_lock() {
    for is_done in [false, true] {
        let (scratch, lock) = begun("index-lock", is_done);
        let other = crate::runner::run_git_write(
            &crate::test_git::a_turn(),
            &scratch.work,
            &["add", "c.md"],
        );
        assert!(other.unwrap().stderr.contains("index.lock"));
        assert_eq!(staged(&scratch), "one.md");
        if is_done {
            lock.becomes_index().unwrap();
        } else {
            drop(lock);
        }
        let names = if is_done { "b.md\none.md" } else { "one.md" };
        assert_eq!(staged(&scratch), names);
        assert_eq!(left(&scratch), Vec::<String>::new());
        scratch.git(&["add", "c.md"]);
    }
}

#[test]
fn a_lock_of_another_git_is_waited_for_and_never_taken_away() {
    let scratch = Scratch::new("index-lock-other");
    let theirs = lock_of(&index_of(&scratch));
    fs::write(&theirs, "").unwrap();
    let error = IndexLock::with_copy(&index_of(&scratch), LOOK)
        .err()
        .unwrap();
    assert!(error.to_string().starts_with("index.lock"), "{error}");
    assert_eq!(unfinished(&scratch.work), Ok(None));
    assert_eq!(left(&scratch), ["index.lock"]);
}

/// The next look at the repository, whatever it is for, ends what is left.
#[test]
fn a_step_that_was_cut_off_is_done_or_was_never_begun_at_the_next_look() {
    for is_done in [false, true] {
        let (scratch, lock) = begun("index-lock-cut", is_done);
        cut_off(lock);
        assert_eq!(left(&scratch).len(), 2);
        assert_eq!(unfinished(&scratch.work), Ok(None));
        let names = if is_done { "b.md\none.md" } else { "one.md" };
        assert_eq!(staged(&scratch), names);
        assert_eq!(left(&scratch), Vec::<String>::new());
        scratch.git(&["add", "c.md"]);
    }
}

#[test]
fn a_step_that_is_at_work_is_left_alone() {
    let (scratch, lock) = begun("index-lock-at-work", true);
    let before = left(&scratch);
    assert_eq!(unfinished(&scratch.work), Ok(None));
    assert_eq!(
        (staged(&scratch).as_str(), left(&scratch)),
        ("one.md", before)
    );
    drop(lock);
}

/// As Git's own message tells people to.
#[test]
fn a_lock_that_somebody_took_away_costs_neither_the_step_nor_what_was_staged_since() {
    for is_staged_since in [false, true] {
        let (scratch, lock) = begun("index-lock-by-hand", true);
        cut_off(lock);
        fs::remove_file(lock_of(&index_of(&scratch))).unwrap();
        scratch.git(&["status"]);
        if is_staged_since {
            scratch.git(&["add", "c.md"]);
        }
        assert_eq!(unfinished(&scratch.work), Ok(None));
        let names = if is_staged_since {
            "c.md\none.md"
        } else {
            "b.md\none.md"
        };
        assert_eq!(staged(&scratch), names);
        assert_eq!(left(&scratch), Vec::<String>::new());
    }
}

/// Another Git took the lock after somebody took Atlas's away.
#[test]
fn a_step_that_was_cut_off_waits_for_the_lock_of_another_git() {
    let (scratch, lock) = begun("index-lock-then-other", true);
    cut_off(lock);
    let theirs = lock_of(&index_of(&scratch));
    fs::remove_file(&theirs).unwrap();
    fs::write(&theirs, "").unwrap();
    assert_eq!(unfinished(&scratch.work), Ok(None));
    assert_eq!(
        (staged(&scratch).as_str(), left(&scratch).len()),
        ("one.md", 2)
    );
    fs::remove_file(theirs).unwrap();
    assert_eq!(unfinished(&scratch.work), Ok(None));
    assert_eq!(staged(&scratch), "b.md\none.md");
}

/// As where the power went: what Git cannot read is no index.
#[test]
fn a_copy_that_git_cannot_read_never_becomes_the_index() {
    let (scratch, lock) = begun("index-lock-torn", true);
    fs::write(lock.file(), "").unwrap();
    cut_off(lock);
    assert_eq!(unfinished(&scratch.work), Ok(None));
    assert_eq!(staged(&scratch), "one.md");
    assert_eq!(left(&scratch), Vec::<String>::new());
}

#[cfg(unix)]
#[test]
fn a_folder_with_a_link_in_it_is_not_atlas_s() {
    let (scratch, lock) = begun("index-lock-link", true);
    let (copy, elsewhere) = (lock.file(), scratch.work.join("elsewhere"));
    fs::rename(&copy, &elsewhere).unwrap();
    std::os::unix::fs::symlink(&elsewhere, &copy).unwrap();
    cut_off(lock);
    assert_eq!(unfinished(&scratch.work), Ok(None));
    assert_eq!(
        (staged(&scratch).as_str(), left(&scratch).len()),
        ("one.md", 2)
    );
}
