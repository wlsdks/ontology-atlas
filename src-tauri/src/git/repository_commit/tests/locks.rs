//! Another Git that holds `index.lock`: it is never deleted, and at most one commit is made.

use super::*;

const LOCK: &str = ".git/index.lock";

fn edits(label: &str) -> Planted {
    let planted = Planted::with_a_name(label, &[("a.txt", "one\n"), ("c.txt", "one\n")]);
    planted.write("a.txt", "two\n");
    planted.write("new.txt", "new\n");
    planted
}

/// The end of a hook that takes the lock as soon as the commit gives it back, and lets it go after
/// `seconds`, or never.
pub(super) fn take_the_lock(seconds: Option<&str>) -> String {
    let then = seconds.map_or_else(String::new, |time| format!("sleep {time}; rm {LOCK}"));
    format!("(while [ -e {LOCK} ]; do :; done; : > {LOCK}; {then}) >/dev/null 2>&1 </dev/null &")
}

#[test]
fn a_lock_that_stands_keeps_the_commit_from_being_made() {
    let planted = edits("commit-locked");
    let shown = planted.shown(&["a.txt", "new.txt"]);
    planted.write(LOCK, "");
    planted.hook("pre-commit", "touch .git/hook-ran");
    let file = crate::verbatim::canonicalize(&planted.work)
        .unwrap()
        .join(LOCK);
    for files in [shown.clone(), shown.into_iter().take(1).collect()] {
        let locked = json!({ "state": "locked", "file": file, "stillStaged": [] });
        planted.refuses(locked, || planted.press(files));
    }
    assert!(!planted.work.join(".git/hook-ran").exists());
    assert!(planted.work.join(LOCK).exists());
}

/// A new file needs the index before the commit does, and that small step is tried again.
#[test]
fn a_lock_let_go_within_the_second_does_not_stop_a_new_file() {
    let planted = edits("commit-locked-briefly");
    let shown = planted.shown(&["a.txt", "new.txt"]);
    planted.write(LOCK, "");
    // Gone once Atlas has met it, which its first `add` shows.
    let folder = crate::test_folder::TestFolder::new("commit-lock-stand-in");
    let path = std::env::var("PATH").unwrap();
    let git = format!(
        "PATH='{path}'; git \"$@\"; ended=$?; \
         case \" $* \" in *' add -N '*) rm -f '{}/{LOCK}';; esac; exit $ended",
        planted.vault()
    );
    crate::test_program::write_stand_in(&folder.join("git"), &git);
    let own_git = crate::git::stand_in::install(&folder, Duration::from_mins(1));
    let answer = planted.press(shown);
    drop(own_git);
    assert_only_what_was_chosen(&planted, &answer, 2);
}

#[test]
fn a_lock_during_the_undo_is_waited_for_and_named_when_it_stays() {
    let refused = |still: &[&str]| json!({ "state": "refused", "by": "hook", "output": [], "stillStaged": still });
    let planted = edits("commit-locked-undo");
    let shown = planted.shown(&["a.txt", "new.txt"]);
    planted.hook(
        "pre-commit",
        &format!("{} exit 1", take_the_lock(Some("0.5"))),
    );
    planted.refuses(refused(&[]), || planted.press(shown.clone()));

    planted.hook("pre-commit", &format!("{} exit 1", take_the_lock(None)));
    assert_eq!(planted.press(shown), refused(&["new.txt"]));
    assert!(planted.work.join(LOCK).exists(), "the lock is another's");
    // The command the page gives.
    planted.remove(LOCK);
    planted.git(&["reset", "-q", "--", "new.txt"]);
    assert_eq!(planted.status(), [" M a.txt", "?? new.txt"]);
}

#[test]
fn a_lock_after_the_commit_names_the_files_the_index_is_behind_in() {
    let hook = "echo formatted > a.txt; echo made > made.txt; git add a.txt made.txt";
    let planted = edits("commit-locked-after");
    let shown = planted.shown(&["a.txt", "new.txt"]);
    planted.hook(
        "pre-commit",
        &format!("{hook}; {}", take_the_lock(Some("0.5"))),
    );
    let answer = planted.press(shown);
    assert_eq!(answer["state"], "committed");
    assert_eq!(answer["stillStaged"], json!([]));
    assert_eq!(planted.git(&["diff", "--cached", "--name-only"]), "");

    planted.write("a.txt", "three\n");
    planted.write("c.txt", "three\n");
    let shown = planted.shown(&["a.txt", "c.txt"]);
    planted.hook("pre-commit", &format!("{hook}; {}", take_the_lock(None)));
    let answer = planted.press(shown);
    assert_eq!(answer["state"], "committed");
    assert_eq!(answer["stillStaged"], json!(["a.txt"]));
    assert_eq!(planted.git(&["rev-list", "--count", "HEAD"]), "3");
    planted.remove(LOCK);
    planted.git(&["reset", "-q", "--", "a.txt"]);
    assert_eq!(planted.status(), [""; 0]);
}

/// The branch itself is locked, which Git meets only after the hooks ran.
#[test]
fn a_locked_branch_is_named_by_its_own_file() {
    let planted = edits("commit-locked-branch");
    let shown = planted.shown(&["a.txt", "new.txt"]);
    planted.write(".git/refs/heads/main.lock", "");
    let before = planted.records();
    let answer = planted.press(shown);
    assert_eq!(answer["state"], "locked");
    let file = answer["file"].as_str().unwrap();
    assert!(file.ends_with(".git/refs/heads/main.lock"), "{file}");
    assert_eq!(planted.records(), before);
}
