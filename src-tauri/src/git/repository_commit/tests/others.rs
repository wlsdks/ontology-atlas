//! Another program that commits to the same branch while a press is under way. Its commit is never
//! answered as the person's, and the index is behind neither.

use super::hooks::three_edits;
use super::merge::{SETTLED, settled_merge};
use super::*;
use crate::git::repository_commit::merge::commit_stopped_merge;
use crate::git::repository_commit::running::{Doing, Part};
use crate::git::test_support::presses::a_turn;

/// `press`, with another program that runs `before` as the commit is about to start and `after` once
/// it ended.
fn beside<T>(planted: &Planted, before: &str, after: &str, press: impl FnOnce() -> T) -> T {
    let folder = crate::test_folder::TestFolder::new("commit-other-program");
    let path = std::env::var("PATH").unwrap();
    let work = planted.work.display();
    let git = format!(
        "export PATH='{path}'\n\
         for word in \"$@\"; do [ \"$word\" = commit ] && is_commit=yes; done\n\
         [ -n \"$is_commit\" ] || exec git \"$@\"\n\
         (cd '{work}' && set -e && {before}) >/dev/null </dev/null || exit 99\n\
         git \"$@\"; code=$?\n\
         (cd '{work}' && set -e && {after}) >/dev/null </dev/null || exit 99\n\
         exit $code"
    );
    crate::test_program::write_stand_in(&folder.join("git"), &git);
    let own_git = crate::test_git::stand_in::install(&folder, Duration::from_mins(1));
    let answer = press();
    drop(own_git);
    answer
}

const OF_ANOTHER_FILE: &str = "git commit -qm agent -- b.txt";

#[track_caller]
fn nothing_is_staged(planted: &Planted) {
    let staged = planted.git(&["diff", "--cached", "--name-status"]);
    assert_eq!(staged, "", "the index is behind a commit");
    assert_eq!(planted.locks(), [""; 0]);
}

fn committed(planted: &Planted, commit: &str, files: usize, also: &[&str]) -> Value {
    let named = |path: &&str| json!({ "path": path, "oldPath": null });
    json!({
        "state": "committed",
        "hash": planted.git(&["rev-parse", commit]),
        "files": files,
        "alsoHeld": also.iter().map(named).collect::<Vec<_>>(),
        "stopped": false,
        "stillStaged": [],
    })
}

#[test]
fn a_commit_on_top_of_another_programs_is_the_one_that_is_answered() {
    let planted = three_edits("others-before", "true");
    let shown = planted.shown(&["a.txt", "new.txt"]);
    let answer = beside(&planted, OF_ANOTHER_FILE, "true", || planted.press(shown));
    assert_eq!(answer, committed(&planted, "HEAD", 2, &[]));
    assert_eq!(planted.last_commit(), ["M a.txt", "A new.txt"]);
    assert_eq!(
        planted.git(&["log", "-1", "--format=%s", "HEAD~1"]),
        "agent"
    );
    nothing_is_staged(&planted);
}

/// The index then has the later text, and is not taken back to the older commit.
#[test]
fn a_commit_under_another_programs_is_the_one_that_is_answered() {
    let format = "echo formatted >> a.txt; git add a.txt";
    for (label, hook, after, also) in [
        ("others-after", "true", OF_ANOTHER_FILE, &[][..]),
        (
            "others-after-same-file",
            "true",
            "echo later > a.txt; git commit -qm agent -- a.txt",
            &[],
        ),
        (
            "others-after-hook",
            format,
            "echo b > b.txt; git commit --no-verify -qm agent -- b.txt",
            &["a.txt"],
        ),
    ] {
        let planted = three_edits(label, hook);
        let shown = planted.shown(&["a.txt", "new.txt"]);
        let answer = beside(&planted, "true", after, || planted.press(shown));
        assert_eq!(answer, committed(&planted, "HEAD~1", 2, also), "{label}");
        nothing_is_staged(&planted);
    }
}

/// What was staged after a later commit of the same file may stand nowhere else.
#[test]
fn a_text_staged_after_a_later_commit_stays_staged() {
    let planted = three_edits("others-staged-after", "true");
    let shown = planted.shown(&["a.txt"]);
    let theirs = "echo later > a.txt; git commit -qm agent -- a.txt; \
                  echo staged > a.txt; git add a.txt; echo disk > a.txt";
    let answer = beside(&planted, "true", theirs, || planted.press(shown));
    assert_eq!(answer, committed(&planted, "HEAD~1", 1, &[]));
    assert_eq!(planted.git(&["show", ":a.txt"]), "staged");
}

/// The lines shown were of another change, so the file is named beside those that went in.
#[test]
fn a_chosen_file_that_another_program_committed_between_is_named() {
    let planted = three_edits("others-same-file", "true");
    let shown = planted.shown(&["a.txt", "new.txt"]);
    let theirs = "echo theirs > a.txt; git commit -qm agent -- a.txt; echo two > a.txt";
    let answer = beside(&planted, theirs, "true", || planted.press(shown));
    assert_eq!(answer, committed(&planted, "HEAD", 2, &["a.txt"]));
    nothing_is_staged(&planted);
}

/// Nothing of what was shown is left to commit.
#[test]
fn files_another_program_committed_are_no_longer_as_they_were_shown() {
    let planted = three_edits("others-same-files", "true");
    let shown = planted.shown(&["a.txt", "new.txt"]);
    let theirs = "git add -A -- a.txt new.txt; git commit -qm agent -- a.txt new.txt";
    let answer = beside(&planted, theirs, "true", || planted.press(shown));
    let expected = json!({ "state": "changed", "paths": ["a.txt", "new.txt"] });
    assert_eq!(answer, expected);
    assert_eq!(planted.git(&["rev-list", "--count", "HEAD"]), "2");
    nothing_is_staged(&planted);
}

#[test]
fn a_refused_commit_is_not_taken_for_another_programs() {
    let planted = three_edits("others-same-words", "echo no; exit 1");
    let shown = planted.shown(&["a.txt", "new.txt"]);
    let theirs = "git commit --no-verify -qm 'Say what changed' -- b.txt a.txt";
    let answer = beside(&planted, theirs, "true", || planted.press(shown));
    let expected = json!({ "state": "refused", "by": "hook", "output": ["no"], "stillStaged": [] });
    assert_eq!(answer, expected);
    nothing_is_staged(&planted);
}

/// Hooks changed the files and the message, so which one is the person's is not known.
#[test]
fn a_commit_that_cannot_be_told_from_another_is_not_guessed() {
    let planted = three_edits("others-unknown", "echo more >> a.txt; git add a.txt");
    planted.hook("commit-msg", "echo rewritten > \"$1\"");
    let shown = planted.shown(&["a.txt"]);
    let theirs = "git commit --no-verify -qm agent -- b.txt";
    let answer = beside(&planted, theirs, "true", || {
        git_commit_chosen(
            planted.vault(),
            "x".into(),
            None,
            Some("main".into()),
            shown,
        )
    });
    let said = answer.expect_err("neither is known");
    assert!(said.starts_with("commit-made-not-compared"), "{said}");
}

/// Git ends with an error there, and says that the commit stands.
#[test]
fn a_commit_whose_index_could_not_be_written_is_said_to_be_made() {
    let planted = three_edits("commit-index-unwritten", "true");
    let shown = planted.shown(&["a.txt"]);
    let lose = "[ \"$1\" = committed ] && rm -f .git/index.lock; exit 0";
    planted.hook("reference-transaction", lose);
    planted.hook("commit-msg", "echo rewritten > \"$1\"");
    let answer = planted.press(shown);
    assert_only_what_was_chosen(&planted, &answer, 1);
    nothing_is_staged(&planted);
}

fn finish(planted: &Planted) -> Value {
    let repo_root = crate::verbatim::canonicalize(&planted.work).unwrap();
    let message = Some(("Finish it", None));
    let answer = commit_stopped_merge(
        &a_turn(),
        &Running::start(Doing::Commit, Part::Work, repo_root),
        message,
        &SETTLED,
        || Ok(Vec::new()),
    );
    serde_json::to_value(answer.unwrap()).unwrap()
}

/// Its conflicts do not come back into the index either.
#[test]
fn a_merge_another_program_finished_is_not_answered_as_the_persons() {
    let planted = settled_merge("others-finished");
    let theirs = "git commit -qm agent";
    let answer = beside(&planted, theirs, "true", || finish(&planted));
    assert_eq!(answer, json!({ "state": "changed", "paths": [] }));
    assert_eq!(planted.git(&["log", "-1", "--format=%s"]), "agent");
    nothing_is_staged(&planted);
}

#[test]
fn a_commit_on_a_merge_another_program_finished_is_the_one_that_is_answered() {
    let planted = settled_merge("others-finished-in-part");
    let theirs = "git reset -q -- mine.txt; git commit -qm agent; git add mine.txt";
    let answer = beside(&planted, theirs, "true", || finish(&planted));
    assert_eq!(answer, committed(&planted, "HEAD", 1, &[]));
    assert_eq!(planted.last_commit(), ["M mine.txt"]);
    nothing_is_staged(&planted);
}
