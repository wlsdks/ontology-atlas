//! Another Git that holds `index.lock`: it is never deleted, and at most one commit is made.

use super::*;

const LOCK: &str = ".git/index.lock";

fn edits(label: &str) -> Planted {
    let planted = Planted::with_a_name(label, &[("a.txt", "one\n"), ("c.txt", "one\n")]);
    planted.write("a.txt", "two\n");
    planted.write("new.txt", "new\n");
    planted
}

/// When another Git lets the lock go.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum LetGo {
    /// Once Atlas has met it.
    OnceMet,
    Never,
}

/// Until this drops, another Git takes the lock as soon as the commit gives it back.
pub(super) struct AnotherGit {
    _own_git: crate::test_git::stand_in::Guard,
    _folder: crate::test_folder::TestFolder,
}

impl AnotherGit {
    pub(super) fn after_the_commit(planted: &Planted, let_go: LetGo) -> Self {
        let folder = crate::test_folder::TestFolder::new("commit-lock-after");
        let path = std::env::var("PATH").unwrap();
        let lock = format!("'{}/{LOCK}'", planted.vault());
        let once_met = match let_go {
            LetGo::OnceMet => format!("rm -f {lock}"),
            LetGo::Never => ":".to_string(),
        };
        let git = format!(
            "PATH='{path}'; git \"$@\"; ended=$?; case \" $* \" in \
             *' commit --quiet '*) : > {lock};; *' update-index '*) {once_met};; esac; exit $ended"
        );
        crate::test_program::write_stand_in(&folder.join("git"), &git);
        Self {
            _own_git: crate::test_git::stand_in::install(&folder, Duration::from_mins(1)),
            _folder: folder,
        }
    }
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
    let own_git = crate::test_git::stand_in::install(&folder, Duration::from_mins(1));
    let answer = planted.press(shown);
    drop(own_git);
    assert_only_what_was_chosen(&planted, &answer, 2);
}

/// The lock was let go meanwhile, and the first try used up all the time there was.
#[test]
fn a_slow_first_try_is_followed_by_another() {
    let tries = std::cell::Cell::new(0);
    let step = || {
        tries.set(tries.get() + 1);
        Ok(tries.get())
    };
    let answer = again_for(Duration::ZERO, step, |tried| *tried == Ok(1));
    assert_eq!(answer, Ok(2));
}

#[test]
fn a_lock_during_the_undo_is_waited_for_and_named_when_it_stays() {
    let refused = |still: &[&str]| json!({ "state": "refused", "by": "hook", "output": [], "stillStaged": still });
    let planted = edits("commit-locked-undo");
    let shown = planted.shown(&["a.txt", "new.txt"]);
    planted.hook("pre-commit", "exit 1");
    planted.refuses(refused(&[]), || {
        let _other = AnotherGit::after_the_commit(&planted, LetGo::OnceMet);
        planted.press(shown.clone())
    });

    let other = AnotherGit::after_the_commit(&planted, LetGo::Never);
    assert_eq!(planted.press(shown), refused(&["new.txt"]));
    drop(other);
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
    planted.hook("pre-commit", hook);
    let other = AnotherGit::after_the_commit(&planted, LetGo::OnceMet);
    let answer = planted.press(shown);
    drop(other);
    assert_eq!(answer["state"], "committed");
    assert_eq!(answer["stillStaged"], json!([]));
    assert_eq!(planted.git(&["diff", "--cached", "--name-only"]), "");

    planted.write("a.txt", "three\n");
    planted.write("c.txt", "three\n");
    let shown = planted.shown(&["a.txt", "c.txt"]);
    let other = AnotherGit::after_the_commit(&planted, LetGo::Never);
    let answer = planted.press(shown);
    drop(other);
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
