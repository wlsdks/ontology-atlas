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
