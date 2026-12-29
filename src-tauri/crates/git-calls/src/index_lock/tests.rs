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

/// As where Atlas is killed: nobody has the owner's file open, and nothing is cleared.
fn cut_off(mut lock: IndexLock) {
    lock.owner.unlock().unwrap();
    let elsewhere = File::open(std::env::current_exe().unwrap()).unwrap();
    drop(std::mem::replace(&mut lock.owner, elsewhere));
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

/// A disk without hard links, as an exFAT one.
#[test]
fn a_lock_that_is_written_counts_as_one_that_is_linked() {
    let (scratch, lock) = begun("index-lock-written", true);
    let name = fs::read(lock.folder.join(LOCK)).unwrap();
    let place = lock_of(&lock.index);
    let error = write_lock(&lock.folder, &lock.index).unwrap_err();
    assert_eq!(error.kind(), ErrorKind::AlreadyExists);
    assert!(error.to_string().starts_with("index.lock"), "{error}");
    assert!(!lock.folder.join(WRITING).exists());

    fs::remove_file(&place).unwrap();
    write_lock(&lock.folder, &lock.index).unwrap();
    assert_eq!(fs::read(&place).unwrap(), name);
    assert!(!lock.folder.join(WRITING).exists());
    cut_off(lock);
    assert_eq!(unfinished(&scratch.work), Ok(None));
    assert_eq!(staged(&scratch), "b.md\none.md");
    assert_eq!(left(&scratch), Vec::<String>::new());
}

/// The page would name a lock that nobody holds.
#[test]
fn a_lock_that_could_not_be_made_is_not_told_as_another_git_s() {
    let (_scratch, lock) = begun("index-lock-unmade", false);
    let nowhere = lock.folder.join("no folder/index");
    let error = write_lock(&lock.folder, &nowhere).unwrap_err();
    assert_eq!(error.kind(), ErrorKind::NotFound);
    assert!(!error.to_string().contains("index.lock"), "{error}");
}

/// Atlas ended between making the lock and writing its name.
#[test]
fn an_empty_lock_is_taken_away_only_where_it_is_atlas_s_own() {
    let old = SystemTime::now() - Duration::from_mins(1);
    for (is_noted, written, goes) in [
        (true, None, true),
        (true, Some(old), false),
        (false, None, false),
    ] {
        let (scratch, lock) = begun("index-lock-empty", true);
        let place = lock_of(&lock.index);
        fs::remove_file(&place).unwrap();
        if is_noted {
            fs::write(lock.folder.join(WRITING), "").unwrap();
        }
        let empty = File::create_new(&place).unwrap();
        if let Some(written) = written {
            empty.set_modified(written).unwrap();
        }
        drop(empty);
        // Atlas is still there, and nobody ends what it does.
        assert_eq!(unfinished(&scratch.work), Ok(None));
        assert_eq!(left(&scratch).len(), 2);
        cut_off(lock);
        assert_eq!(unfinished(&scratch.work), Ok(None));
        assert_eq!(!place.exists(), goes, "{is_noted} {written:?}");
        assert_eq!(staged(&scratch) == "b.md\none.md", goes);
    }
}

#[test]
fn a_look_leaves_a_lock_that_is_being_made_alone() {
    let scratch = Scratch::new("index-lock-looks");
    let index = index_of(&scratch);
    let is_over = std::sync::atomic::AtomicBool::new(false);
    let failed: Vec<Error> = std::thread::scope(|scope| {
        for _ in 0..4 {
            scope.spawn(|| {
                while !is_over.load(Ordering::Relaxed) {
                    end_left(&scratch.work, &index);
                }
            });
        }
        let presses = (0..150).map(|_| IndexLock::with_copy(&index, LONGEST_READ).map(drop));
        let failed = presses.filter_map(Result::err).collect();
        is_over.store(true, Ordering::Relaxed);
        failed
    });
    assert!(failed.is_empty(), "{failed:?}");
    assert_eq!(left(&scratch), Vec::<String>::new());
}

#[test]
fn a_step_whose_lock_is_gone_replaces_no_index_that_somebody_changed() {
    for is_staged_since in [false, true] {
        let (scratch, lock) = begun("index-lock-lost", true);
        fs::remove_file(lock_of(&lock.index)).unwrap();
        if is_staged_since {
            scratch.git(&["add", "c.md"]);
        }
        assert_eq!(lock.becomes_index().is_err(), is_staged_since);
        let names = if is_staged_since {
            "c.md\none.md"
        } else {
            "b.md\none.md"
        };
        assert_eq!(staged(&scratch), names);
        assert_eq!(left(&scratch), Vec::<String>::new());
    }
}

/// The commit leaves the entries as the step found them.
#[test]
fn a_step_that_was_cut_off_replaces_no_index_after_a_commit() {
    let scratch = Scratch::new("index-lock-commit");
    write(&scratch, "c.md");
    scratch.git(&["add", "c.md"]);
    let lock = IndexLock::with_copy(&index_of(&scratch), LONGEST_READ).unwrap();
    let turn = crate::test_git::a_turn();
    let back = lock.change(&turn, &scratch.work, &["reset", "-q", "--merge", "HEAD"]);
    assert!(back.unwrap().success());
    cut_off(lock);
    fs::remove_file(lock_of(&index_of(&scratch))).unwrap();
    scratch.git(&["commit", "-qm", "by hand"]);
    assert_eq!(unfinished(&scratch.work), Ok(None));
    assert_eq!(staged(&scratch), "c.md\none.md");
    assert_eq!(left(&scratch), Vec::<String>::new());
}
