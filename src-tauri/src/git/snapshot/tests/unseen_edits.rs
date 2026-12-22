//! A file Git was told to assume unchanged. Status leaves its edits out, and `git commit -- <folder>`
//! stores them.

use std::fs;

use crate::git::snapshot::git_snapshot;
use crate::git::test_support::Scratch;

const REFUSAL: &str = "commit-unseen-edits";

/// `.env` is committed and marked with `flag`; `seen.md` has a change the person sees.
fn marked(name: &str, flag: &str) -> Scratch {
    let scratch = Scratch::new(name);
    scratch.commit(".env", "TOKEN=\n");
    scratch.git(&["update-index", flag, ".env"]);
    fs::write(scratch.work.join("seen.md"), "seen").unwrap();
    scratch
}

fn commits(scratch: &Scratch) -> Result<bool, String> {
    git_snapshot(scratch.vault(), None, None, None).map(|done| done.committed)
}

#[track_caller]
fn refuses(scratch: &Scratch, names: &str) {
    let folder = scratch.work.join(".git");
    let records = || {
        let mut files: Vec<_> = fs::read_dir(&folder)
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        files.sort();
        let index = fs::read(folder.join("index")).unwrap();
        (scratch.git(&["rev-parse", "HEAD"]), index, files)
    };
    let before = records();
    assert_eq!(commits(scratch), Err(format!("{REFUSAL}: {names}")));
    assert!(before == records(), "a refused commit changed Git");
}

#[test]
fn an_edit_status_does_not_show_is_never_committed() {
    let scratch = marked("unseen-edit", "--assume-unchanged");
    fs::write(scratch.work.join(".env"), "TOKEN=now-secret\n").unwrap();
    assert!(!scratch.git(&["status", "--porcelain"]).contains(".env"));

    refuses(&scratch, ".env");

    // The way out the sentence names: the mark taken away, the person sees it and commits it.
    scratch.git(&["update-index", "--no-assume-unchanged", ".env"]);
    assert_eq!(commits(&scratch), Ok(true));
}

/// A commit records that the file is gone, which status does not show either.
#[test]
fn a_file_removed_behind_the_mark_is_named_too() {
    let scratch = marked("unseen-gone", "--assume-unchanged");
    fs::remove_file(scratch.work.join(".env")).unwrap();
    refuses(&scratch, ".env");
}

/// Announced with `git add -N` under its new name, Git pairs the two and would name only that one.
#[test]
fn a_file_moved_behind_the_mark_is_named_too() {
    let scratch = marked("unseen-moved", "--assume-unchanged");
    let place = |name: &str| scratch.work.join(name);
    fs::rename(place(".env"), place("moved.txt")).unwrap();
    scratch.git(&["add", "-N", "moved.txt"]);
    refuses(&scratch, ".env");
}

/// Git compares the content of a file written in the second its index was, since neither time nor
/// size then tells an edit. The copy Atlas asks about must not look newer than the index.
#[test]
fn an_edit_of_the_same_size_in_the_second_of_the_index_is_never_committed() {
    let scratch = Scratch::new("unseen-same-second");
    scratch.git(&["config", "core.trustCtime", "false"]);
    let earlier = std::time::SystemTime::now() - std::time::Duration::from_secs(60);
    let set_time = |name: &str| {
        let file = fs::File::options()
            .append(true)
            .open(scratch.work.join(name));
        file.and_then(|file| file.set_modified(earlier)).unwrap();
    };
    fs::write(scratch.work.join(".env"), "TOKEN=\n").unwrap();
    set_time(".env");
    scratch.git(&["add", ".env"]);
    scratch.git(&["commit", "-qm", "one"]);
    scratch.git(&["update-index", "--assume-unchanged", ".env"]);
    fs::write(scratch.work.join(".env"), "SECRET\n").unwrap();
    set_time(".env");
    set_time(".git/index");
    fs::write(scratch.work.join("seen.md"), "seen").unwrap();
    refuses(&scratch, ".env");
}

/// Git writes a split index as two files, and Atlas leaves none of its own beside them.
#[test]
fn an_unseen_edit_is_found_through_a_split_index() {
    let scratch = marked("unseen-split", "--assume-unchanged");
    scratch.git(&["config", "core.splitIndex", "true"]);
    scratch.git(&["config", "splitIndex.maxPercentChange", "0"]);
    scratch.git(&["update-index", "--split-index"]);
    fs::write(scratch.work.join(".env"), "TOKEN=now-secret\n").unwrap();
    refuses(&scratch, ".env");
}

/// Written again with the text Git has: its time differs and its content does not.
#[test]
fn a_marked_file_without_an_edit_holds_no_commit() {
    let scratch = marked("unseen-same", "--assume-unchanged");
    fs::remove_file(scratch.work.join(".env")).unwrap();
    fs::write(scratch.work.join(".env"), "TOKEN=\n").unwrap();
    assert_eq!(commits(&scratch), Ok(true));
}

/// The commit itself leaves these out, so they hold nothing back.
#[test]
fn an_edit_of_a_file_left_out_of_the_checkout_stays_out_of_the_commit() {
    let scratch = marked("unseen-skip", "--skip-worktree");
    fs::write(scratch.work.join(".env"), "TOKEN=now-secret\n").unwrap();
    assert_eq!(commits(&scratch), Ok(true));
    assert_eq!(scratch.git(&["show", "HEAD:.env"]), "TOKEN=");
}

/// No commit is made without a change the person sees, and outside the folder none is recorded.
#[test]
fn an_unseen_edit_the_commit_would_not_hold_refuses_nothing() {
    let scratch = marked("unseen-elsewhere", "--assume-unchanged");
    fs::write(scratch.work.join(".env"), "TOKEN=now-secret\n").unwrap();
    let vault = scratch.work.join("vault");
    fs::create_dir(&vault).unwrap();
    fs::write(vault.join("one.md"), "one").unwrap();
    let vault = vault.to_string_lossy().into_owned();
    let done = git_snapshot(vault, None, None, None).unwrap();
    assert!(done.committed);
    assert_eq!(scratch.git(&["show", "HEAD:.env"]), "TOKEN=");

    fs::remove_file(scratch.work.join("seen.md")).unwrap();
    assert_eq!(commits(&scratch), Ok(false));
}
