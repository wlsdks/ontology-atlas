//! Git ends in the middle of its own abort: some files are the last commit's again, and the merge
//! and the index stand.

use std::os::unix::fs::PermissionsExt;

use super::*;
use git_review::test_support::presses::git_held_texts;

/// Settled in part, so that the merge is not ready.
const BY_HAND: &str =
    "half an hour of settling by hand\n<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> side\n";

/// A conflict settled by hand on disk alone, an edit on top of the merge, and files that the merge
/// changed, added and deleted.
fn settled_by_hand(label: &str) -> Planted {
    let sides = Sides {
        before: &[
            ("a.txt", COMMON),
            ("brought.txt", "old\n"),
            ("edited.txt", "old\n"),
            ("gone/one.txt", "gone\n"),
            ("z/last.txt", "old\n"),
        ],
        ours: &[Write("a.txt", OURS)],
        theirs: &[
            Write("a.txt", THEIRS),
            Write("brought.txt", b"new\n"),
            Write("edited.txt", b"new\n"),
            Remove("gone/one.txt"),
            Write("added/one.txt", b"added\n"),
            Write("z/last.txt", b"new\n"),
        ],
    };
    let planted = sides.stop(label);
    planted.write("a.txt", BY_HAND);
    planted.write("edited.txt", "edited\n");
    planted
}

#[track_caller]
fn assert_same_but_for_times(planted: &Planted, before: &Whole) {
    let after = Whole::of(planted);
    assert_eq!(after.texts(), before.texts());
    assert_eq!(after.index, before.index);
    assert_eq!(after.head, before.head);
    assert_eq!(after.merge_head, before.merge_head);
    assert_eq!(stopped(planted)["ready"], false);
    assert_eq!(settled(planted, "a.txt"), Value::Null);
}

/// What a real Git leaves when a folder may not be written.
#[test]
fn a_folder_that_git_may_not_write_leaves_everything_as_it_was() {
    let planted = settled_by_hand("abort-half-folder");
    let folder = planted.work.join("z");
    fs::set_permissions(&folder, fs::Permissions::from_mode(0o555)).unwrap();
    let before = Whole::of(&planted);
    let answer = aborted(&planted, &asked(&planted));
    assert_eq!(answer["state"], "refused", "{answer}");
    assert_same_but_for_times(&planted, &before);
    assert_eq!(json!(git_held_texts(planted.vault()).unwrap()), json!([]));
    fs::set_permissions(&folder, fs::Permissions::from_mode(0o755)).unwrap();
    assert_eq!(aborted(&planted, &asked(&planted))["state"], "aborted");
    assert_as_committed(&planted);
}

/// Git's part of an abort, up to its middle.
fn half(planted: &Planted, then: &str) -> String {
    let work = planted.work.display();
    format!(
        "case \" $* \" in *' --abort '*) cd '{work}'; mkdir -p gone\n\
         for one in a.txt brought.txt edited.txt gone/one.txt; do\n\
         rm -f $one; git show HEAD:$one > $one; done\n\
         rm -r added; {then} echo 'error: no room' >&2; exit 128;; esac"
    )
}

#[test]
fn everything_that_git_had_taken_back_is_given_back() {
    let planted = settled_by_hand("abort-half");
    let question = asked(&planted);
    let before = Whole::of(&planted);
    let answer = {
        let _half = with_git(&planted, "2.54.0", &half(&planted, ""));
        aborted(&planted, &question)
    };
    assert_eq!(
        answer,
        json!({"state": "refused", "reason": "error: no room"})
    );
    assert_same_but_for_times(&planted, &before);
    assert!(!planted.work.join("gone").exists());
    assert_eq!(asked(&planted), question);
}

/// A file that cannot come back is named, and the merge is not ready through it.
#[test]
fn what_does_not_come_back_is_named() {
    let planted = settled_by_hand("abort-half-stays");
    let question = asked(&planted);
    let before = Whole::of(&planted);
    // Another program writes one file in the same moment.
    let writes = half(&planted, "echo agent > a.txt; echo agent > brought.txt;");
    let answer = {
        let _half = with_git(&planted, "2.54.0", &writes);
        aborted(&planted, &question)
    };
    let paths = ["a.txt", "brought.txt"];
    assert_eq!(
        answer,
        json!({"state": "notBack", "paths": paths, "reason": "error: no room"})
    );
    let mut expected = before.texts();
    for path in paths {
        expected.insert(path, b"agent\n");
    }
    assert_eq!(Whole::of(&planted).texts(), expected);
    // The text of the conflict is held.
    let held = json!(git_held_texts(planted.vault()).unwrap());
    assert_eq!(held.as_array().unwrap().len(), 1);
    assert_eq!(held[0]["files"][0]["path"], "a.txt");
    planted.remove("a.txt");
    let number = u32::try_from(held[0]["files"][0]["putBack"].as_u64().unwrap()).unwrap();
    let kept = git_review::held_text::git_held_text(planted.vault(), number);
    assert_eq!(kept.unwrap().as_deref(), Some(BY_HAND));
}

/// A file that the person had taken away, in conflict and brought by the merge.
#[test]
fn a_file_that_was_gone_is_gone_again_or_named() {
    let planted = settled_by_hand("abort-half-gone");
    planted.remove("a.txt");
    planted.remove("brought.txt");
    let question = asked(&planted);
    let before = Whole::of(&planted);
    let answer = {
        let _half = with_git(&planted, "2.54.0", &half(&planted, ""));
        aborted(&planted, &question)
    };
    assert_eq!(
        answer,
        json!({"state": "refused", "reason": "error: no room"})
    );
    assert_eq!(Whole::of(&planted).texts(), before.texts());
    assert_eq!(asked(&planted), question);

    // Another program writes one of them in the same moment, and that text is no abort's.
    let answer = {
        let writes = half(&planted, "echo agent > brought.txt;");
        let _half = with_git(&planted, "2.54.0", &writes);
        aborted(&planted, &question)
    };
    assert_eq!(
        answer,
        json!({"state": "notBack", "paths": ["brought.txt"], "reason": "error: no room"})
    );
    let mut expected = before.texts();
    expected.insert("brought.txt", b"agent\n");
    assert_eq!(Whole::of(&planted).texts(), expected);
}

/// Not even a file that the merge has nothing to do with goes unsaid.
#[test]
fn a_file_of_the_persons_own_that_is_not_back_is_named() {
    let planted = settled_by_hand("abort-half-own");
    planted.write("mine.txt", "mine\n");
    planted.git(&["add", "mine.txt"]);
    let question = asked(&planted);
    let answer = {
        let writes = half(&planted, "echo agent > mine.txt;");
        let _half = with_git(&planted, "2.54.0", &writes);
        aborted(&planted, &question)
    };
    assert_eq!(
        answer,
        json!({"state": "notBack", "paths": ["mine.txt"], "reason": "error: no room"})
    );
}

/// No question about what the abort left is answered, so nothing of the merge comes back alone.
#[test]
fn only_what_is_not_back_is_named_where_git_answers_nothing() {
    let planted = settled_by_hand("abort-half-silent");
    let question = asked(&planted);
    let before = Whole::of(&planted);
    let is_over = planted.work.join(".git/is-over");
    let silent = format!(
        "{}\n case \" $* \" in *' --name-only '*) \
         test -e '{}' && {{ echo 'error: no process' >&2; exit 128; }};; esac",
        half(&planted, &format!("touch '{}';", is_over.display())),
        is_over.display()
    );
    let answer = {
        let _silent = with_git(&planted, "2.54.0", &silent);
        aborted(&planted, &question)
    };
    planted.remove(".git/is-over");
    assert_eq!(answer["state"], "notBack", "{answer}");
    let after = Whole::of(&planted);
    let (after, before) = (after.texts(), before.texts());
    let names: BTreeSet<&str> = before.keys().chain(after.keys()).copied().collect();
    let differ = names
        .iter()
        .filter(|name| before.get(*name) != after.get(*name));
    let differ: Vec<&str> = differ.copied().collect();
    assert_eq!(differ, ["added/one.txt", "brought.txt"]);
    assert_eq!(answer["paths"], json!(differ));
}

/// Another Git takes the index's lock once the press has changed it, and keeps it.
fn pressed_while_locked(planted: &Planted, press: impl Fn() -> Value) -> Value {
    let answer = {
        let lock = planted.work.join(".git/index.lock");
        let locks = format!(
            "case \" $* \" in *' --index-info '*) git \"$@\"; said=$?\n\
             : > '{}'; exit $said;; esac",
            lock.display()
        );
        let _locking = with_git(planted, "2.54.0", &locks);
        press()
    };
    planted.remove(".git/index.lock");
    // The random name of a test's folder reads as a secret, so the lock's path may be masked.
    let reason = answer["reason"].as_str().unwrap();
    assert!(reason.contains("Unable to create"), "{answer}");
    answer
}

#[test]
fn an_index_that_a_settle_cannot_put_back_is_no_mere_lock() {
    let planted = settled_by_hand("settle-locked-midway");
    let before = Whole::of(&planted);
    let answer = pressed_while_locked(&planted, || choose(&planted, "a.txt", Choice::Theirs));
    assert_eq!(answer["state"], "notBack");
    assert_eq!(answer["paths"], json!(["a.txt"]));
    let after = Whole::of(&planted);
    assert_ne!(after.index, before.index);
    assert_eq!(after.files, before.files);
}

#[test]
fn an_index_that_an_abort_cannot_put_back_is_no_mere_lock() {
    let planted = settled_by_hand("abort-locked-midway");
    planted.write("mine.txt", "mine\n");
    planted.git(&["add", "mine.txt"]);
    let question = asked(&planted);
    let before = Whole::of(&planted);
    let answer = pressed_while_locked(&planted, || aborted(&planted, &question));
    assert_eq!(answer["state"], "notBack");
    assert_eq!(answer["paths"], json!(["mine.txt"]));
    let after = Whole::of(&planted);
    assert_ne!(after.index, before.index);
    assert_eq!(after.files, before.files);
}
