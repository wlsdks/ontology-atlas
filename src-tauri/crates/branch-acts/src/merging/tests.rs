//! A branch merged and taken back, over real repositories.

#![cfg_attr(
    unix,
    expect(
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "it makes and reads a repository with the plain Git"
    )
)]

use std::fs;

use git_calls::test_git::a_turn;

use super::looking::{FilesNamed, MergeBrings, MergeLooked, look};
use super::undoing::{MergeUndone, ToUndo};
use super::*;
use crate::refusal::NotForeseen;
#[cfg(unix)]
use crate::test_repository::git_in;
use crate::test_repository::{Planted, names, run_in};

mod as_plain_git;
#[cfg(unix)]
mod cut_off;
#[cfg(unix)]
mod hooks;
#[cfg(unix)]
mod killed;
#[cfg(unix)]
mod landing;
#[cfg(unix)]
mod left_over;
mod refused;
#[cfg(unix)]
mod staged_meanwhile;
#[cfg(unix)]
mod stopped;
mod taken_back;
mod told_early;

const NOTE: &str = "문서/새 노트.md";
const FEATURE: &str = "기능/결제";
/// Only the merge itself has this word: the look asks for the attribute `merge` before it.
#[cfg(unix)]
const AT_THE_MERGE: &str = "--no-overwrite-ignore";
const REMOTE: &str = "refs/remotes/origin/기능/결제";

fn local(branch: &str) -> MergeFrom {
    let asked = serde_json::json!({ "kind": "local", "branch": branch });
    serde_json::from_value(asked).unwrap()
}

fn of_origin(branch: &str) -> MergeFrom {
    let asked = serde_json::json!({ "kind": "remote", "remote": "origin", "branch": branch });
    serde_json::from_value(asked).unwrap()
}

/// `NOTE` has a line of each side, far enough apart, and each side has a file of its own.
fn two_sides(label: &str) -> Planted {
    let lines = |first: &str, last: &str| format!("{first}\n1\n2\n3\n4\n5\n{last}\n");
    let repo = Planted::new(label, &[(NOTE, &lines("a", "z")), (".gitignore", ".env\n")]);
    repo.branch_with(
        FEATURE,
        &[(NOTE, &lines("a", "theirs")), ("그쪽 것.md", "theirs\n")],
    );
    repo.commit(&[(NOTE, &lines("ours", "z")), ("b.md", "b\n")]);
    repo
}

/// Both sides changed the one line of `b.md`.
fn clash(label: &str) -> Planted {
    let repo = Planted::new(label, &[("b.md", "b\n"), (NOTE, "one\n")]);
    repo.branch_with(FEATURE, &[("b.md", "theirs\n"), ("그쪽 것.md", "theirs\n")]);
    repo.commit(&[("b.md", "ours\n")]);
    repo
}

fn to_merge(repo: &Planted, from: MergeFrom, at_conflict: AtConflict) -> ToMerge {
    let name = if from.is_of_a_remote() {
        format!("refs/remotes/{}", from.name())
    } else {
        format!("refs/heads/{}", from.name())
    };
    ToMerge {
        vault: repo.vault(),
        commit: repo.git(&["rev-parse", &name]),
        from,
        shown: repo.here(),
        at_conflict,
    }
}

/// As the door does it: it looks, and where nothing refuses, Git acts.
fn pressed(asked: &ToMerge) -> Ended {
    match asked.look() {
        Ok(Ok(plan)) => asked.merge(&a_turn(), &plan, &|_| true),
        Ok(Err(BranchRefusal::EditsAside { .. })) => asked.list_edits_aside(&a_turn()),
        Ok(Err(why)) => Became::Done(BranchMerged::Refused { why }),
        Err(failure) => Became::NotDone(failure),
    }
}

fn merge(repo: &Planted, at_conflict: AtConflict) -> Ended {
    pressed(&to_merge(repo, local(FEATURE), at_conflict))
}

fn why_not(repo: &Planted, at_conflict: AtConflict) -> BranchRefusal {
    let before = repo.everything();
    let went = merge(repo, at_conflict);
    let Became::Done(BranchMerged::Refused { why }) = went else {
        panic!("{went:?}");
    };
    assert_eq!(repo.everything(), before);
    why
}

/// The way back from the merge `went`.
fn undo_of(repo: &Planted, went: &Ended) -> ToUndo {
    let Became::Done(BranchMerged::Merged { before, commit, .. }) = went else {
        panic!("{went:?}");
    };
    ToUndo {
        vault: repo.vault(),
        branch: "main".into(),
        before: before.clone(),
        commit: commit.clone(),
    }
}

fn undone(undo: &ToUndo) -> Became<MergeUndone, BranchActFailure> {
    match undo.look() {
        Ok(Ok(undoable)) => undo.undo(&a_turn(), &undoable),
        Ok(Err(why)) => Became::Done(MergeUndone::Refused { why }),
        Err(failure) => Became::NotDone(failure),
    }
}

/// What a merge left: its trees, its parents and its message, and every file.
fn result(repo: &Planted) -> (String, crate::test_repository::Everything) {
    let mut all = repo.everything();
    // The hash of the merge commit holds its second.
    all.git.remove(2);
    (repo.git(&["log", "-1", "--format=%T%n%P%n%an%n%B"]), all)
}

fn looked(repo: &Planted, from: &MergeFrom) -> MergeLooked {
    let before = repo.everything();
    let looked = look(&repo.vault(), from).unwrap();
    assert_eq!(repo.everything(), before);
    looked
}

fn named(files: &[&str]) -> FilesNamed {
    FilesNamed {
        total: Count::of(files.len() as u64),
        names: names(files),
    }
}

#[test]
fn a_merge_is_the_one_that_git_makes() {
    for (setting, value) in [("x.y", "z"), ("merge.log", "true"), ("merge.ff", "false")] {
        for from in [local(FEATURE), of_origin(FEATURE)] {
            let repo = two_sides("merge-same");
            repo.git(&["update-ref", REMOTE, FEATURE]);
            repo.git(&["config", setting, value]);
            let (name, start) = (from.name(), repo.head());
            let went = pressed(&to_merge(&repo, from, AtConflict::Refuse));
            let Became::Done(BranchMerged::Merged {
                how,
                before,
                commit,
                files,
                elsewhere,
                not_written,
                kept,
            }) = went
            else {
                panic!("{went:?}");
            };
            assert_eq!((how, &before), (MergeWay::Merge, &start));
            assert_eq!(commit, repo.head());
            assert_eq!(files, Some(Count::of(2)));
            assert_eq!((elsewhere, not_written), (None, Some(Vec::new())));
            assert_eq!(kept, Vec::new());
            let ours = result(&repo);
            repo.git(&["reset", "-q", "--hard", &start]);
            repo.git(&["merge", "-q", "--no-edit", &name]);
            assert_eq!(ours, result(&repo), "{setting} {name}");
        }
    }
}

#[test]
fn a_branch_without_commits_of_its_own_only_moves_on() {
    let repo = Planted::new("merge-forward", &[(NOTE, "one\n")]);
    let theirs = repo.branch_with(FEATURE, &[(NOTE, "two\n")]);
    repo.write("새 것.md", "new\n");
    repo.write("b.md", "staged\n");
    repo.git(&["add", "b.md"]);
    let brings = looked(&repo, &local(FEATURE));
    assert_eq!(brings.commit, theirs);
    assert_eq!(brings.commits, Some(Count::of(1)));
    let files = Count::of(1);
    assert_eq!(brings.brings, MergeBrings::Forward { files });
    assert_eq!(brings.against, None);
    let went = merge(&repo, AtConflict::Refuse);
    let as_told = BranchMerged::Merged {
        how: MergeWay::Forward,
        before: repo.git(&["rev-parse", "HEAD@{1}"]),
        commit: theirs.clone(),
        files: Some(files),
        elsewhere: None,
        not_written: Some(Vec::new()),
        kept: Vec::new(),
    };
    assert_eq!(went, Became::Done(as_told));
    assert_eq!(repo.head(), theirs);
    assert_eq!(repo.text("새 것.md"), "new\n");
    assert_eq!(repo.git(&["diff", "--cached", "--name-only"]), "b.md");

    let again = BranchRefusal::AlreadyIn {
        branch: FEATURE.into(),
    };
    assert_eq!(why_not(&repo, AtConflict::StopThere), again);
    let brings = looked(&repo, &local(FEATURE));
    assert_eq!(brings.brings, MergeBrings::AlreadyIn);
    assert_eq!(brings.against, Some(again));
}

#[test]
fn a_look_names_the_files_a_merge_would_stop_at_and_the_merge_stops_there() {
    let repo = clash("merge-clash");
    repo.write(NOTE, "mine\n");
    repo.write("새 것.md", "new\n");
    let brings = looked(&repo, &local(FEATURE));
    assert_eq!(brings.commits, Some(Count::of(1)));
    let as_told = MergeBrings::Merge {
        files: Count::of(2),
        conflicts: named(&["b.md"]),
        undecided: named(&[]),
    };
    assert_eq!((brings.brings, brings.against), (as_told, None));

    let files = names(&["b.md"]);
    let refused = BranchRefusal::Conflicts {
        files: files.clone(),
    };
    assert_eq!(why_not(&repo, AtConflict::Refuse), refused);

    let because = MergeStopped::Conflicts { files };
    let went = merge(&repo, AtConflict::StopThere);
    assert_eq!(
        went,
        Became::Done(BranchMerged::Stopped {
            because,
            elsewhere: None
        })
    );
    assert_eq!(repo.text(NOTE), "mine\n");
    assert_eq!(repo.text("새 것.md"), "new\n");
    // What is left is what Git leaves, which the page of a stopped merge reads.
    let left = || {
        let of_git = |name: &str| fs::read_to_string(repo.work.join(".git").join(name)).unwrap();
        let index = repo.git(&["ls-files", "-s"]);
        (
            of_git("MERGE_HEAD"),
            of_git("MERGE_MSG"),
            index,
            repo.text("그쪽 것.md"),
        )
    };
    let ours = left();
    repo.git(&["merge", "--abort"]);
    assert_eq!(repo.text(NOTE), "mine\n");
    let plain = run_in(&repo.work, &["merge", "-q", "--no-edit", FEATURE]);
    assert!(!plain.status.success());
    assert_eq!(ours, left());
}
