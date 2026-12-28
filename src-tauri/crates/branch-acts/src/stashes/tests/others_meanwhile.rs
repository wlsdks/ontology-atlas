//! All worktrees share one list, and another program may change it between any two steps.

use super::*;
use crate::test_repository::git_in;

const ENDED: &str = "git \"$@\" >/dev/null 2>&1; kill -9 $$";

/// Another worktree with a change, and what puts that aside.
fn agents_folder(repo: &Planted) -> String {
    let there = repo.dir.join("다른 폴더");
    let folder = there.to_str().unwrap();
    repo.git(&["worktree", "add", "-q", "-b", "other", folder]);
    git_in(
        &there,
        &["commit", "-q", "--allow-empty", "-m", "an agent's"],
    );
    write_in(&there, "b.md", "an agent's\n");
    format!("(cd '{folder}' && git stash push -q -m 'agent one')")
}

#[test]
fn a_stash_pushed_by_another_worktree_between_the_look_and_the_drop_is_kept() {
    let repo = with_changes("meanwhile-drop");
    let push = agents_folder(&repo);
    let before = repo.everything().files;
    let stash = repo.stash();
    let went = repo.beside("drop", &push, || repo.give_back(&stash));

    assert_eq!(went, returned());
    assert_eq!(repo.everything().files, before);
    let list = repo.git(&["stash", "list", "--format=%gs"]);
    assert_eq!(list, "On other: agent one");
    let theirs = repo.stashes().remove(0);
    assert_eq!(repo.git(&["show", &format!("{theirs}:b.md")]), "an agent's");
}

#[test]
fn a_stash_pushed_by_another_while_this_one_is_made_is_not_taken_for_it() {
    let repo = with_changes("meanwhile-push");
    let push = agents_folder(&repo);
    let stash = repo.beside("store", &push, || repo.stash());
    assert_eq!(repo.stashes().len(), 2);
    assert_eq!(repo.git(&["show", &format!("{stash}:b.md")]), "edited");
}

#[test]
fn a_drop_ended_on_the_way_is_told_by_what_is_on_the_list() {
    let repo = with_changes("meanwhile-killed");
    let stash = repo.stash();
    let went = repo.beside("drop", "kill -9 $$", || repo.drop_stash(&stash));
    assert_eq!(went, Became::NotDone(BranchActFailure::GitStopped));
    assert_eq!(repo.stashes(), std::slice::from_ref(&stash));

    let went = repo.beside("drop", ENDED, || repo.drop_stash(&stash));
    assert_eq!(went, Became::Done(StashDropped::Dropped { stash }));
    assert_eq!(repo.stashes(), Vec::<String>::new());
}

#[test]
fn a_return_ended_on_the_way_keeps_the_stash() {
    let repo = with_changes("meanwhile-return");
    let stash = repo.stash();
    let went = repo.beside("apply", ENDED, || repo.give_back(&stash));
    assert_eq!(went, Became::Unknown);
    assert_eq!(repo.stashes(), [stash]);
}
