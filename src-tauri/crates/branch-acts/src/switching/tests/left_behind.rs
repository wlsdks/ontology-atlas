//! What a switch leaves as it was, or tells of: settings, marks, commits without a name, and names a
//! disk writes in another way.

use super::*;
use crate::test_repository::returned;

#[cfg(unix)]
#[test]
fn a_remote_branch_that_cannot_be_followed_leaves_no_branch_behind() {
    let repo = Planted::new("left-follow", &[("a.md", "a\n")]);
    repo.git(&["update-ref", "refs/remotes/origin/feature", "HEAD"]);
    repo.git(&["config", "remote.origin.url", "https://example.invalid/x"]);
    let fetch = "+refs/heads/*:refs/remotes/origin/*";
    repo.git(&["config", "remote.origin.fetch", fetch]);
    // An earlier branch of this name was described.
    repo.git(&[
        "config",
        "branch.feature.description",
        "my notes\nof two lines",
    ]);
    let before = repo.everything();
    let lock = repo.work.join(".git/config.lock");
    fs::write(&lock, "").unwrap();
    let went = repo.go(of_origin("feature"), ChangesGo::Bring);
    fs::remove_file(&lock).unwrap();
    assert_eq!(went, Became::NotDone(BranchActFailure::GitStopped));
    assert_eq!(repo.everything(), before);

    // Followed already as the switch itself fails.
    let went = repo.beside("switch", "exit 1", || {
        repo.commit(&[("later.md", "later\n")]);
        repo.go(of_origin("feature"), ChangesGo::Bring)
    });
    assert_eq!(went, Became::NotDone(BranchActFailure::GitStopped));
    let described = ["config", "--get-regexp", "^branch\\."];
    assert_eq!(
        repo.git(&described),
        "branch.feature.description my notes\nof two lines"
    );
    assert_eq!(repo.git(&["branch", "--list", "feature"]), "");

    assert_eq!(
        repo.go(of_origin("feature"), ChangesGo::Bring),
        switched("feature")
    );
    assert_eq!(
        repo.git(&["config", "branch.feature.merge"]),
        "refs/heads/feature"
    );
}

#[test]
fn a_commit_no_branch_has_is_told_as_it_is_left() {
    let repo = Planted::new("left-commit", &[("a.md", "a\n")]);
    repo.git(&["branch", FEATURE]);
    repo.git(&["switch", "-q", "--detach"]);
    assert_eq!(repo.switch(FEATURE, ChangesGo::Bring), switched(FEATURE));

    repo.git(&["switch", "-q", "--detach"]);
    let alone = repo.commit(&[("w.md", "work on no branch\n")]);
    // A stash holds it only as long as the stash is there.
    repo.write("w.md", "more\n");
    let Became::Done(BranchSwitched::Switched { left_commit, .. }) =
        repo.switch(FEATURE, ChangesGo::Stash)
    else {
        panic!("it was refused");
    };
    assert_eq!(left_commit.as_deref(), Some(alone.as_str()));
    let to = Goal::NewAt {
        name: "살린-것".into(),
        commit: alone,
    };
    assert_eq!(repo.go(to, ChangesGo::Bring), switched("살린-것"));
    assert_eq!(repo.text("w.md"), "work on no branch\n");
}

/// A Korean name in separate letters, as a Mac's Finder may write it.
#[cfg(target_os = "macos")]
#[test]
fn a_name_the_disk_holds_apart_is_new_and_not_ignored() {
    let apart = "\u{1112}\u{1161}\u{11ab}.md";
    let repo = Planted::new("left-apart", &[("a.md", "a\n")]);
    repo.branch_with(FEATURE, &[("\u{d55c}.md", "theirs\n")]);
    repo.write(apart, "mine\n");
    let BranchRefusal::InWay { new, ignored, .. } =
        repo.no_way(Goal::Branch(FEATURE.into()), ChangesGo::Bring)
    else {
        panic!("another reason");
    };
    assert_eq!((new.len(), ignored), (1, Vec::new()));
    let stash = stashed_on_the_way(repo.switch(FEATURE, ChangesGo::Stash));
    assert_eq!(repo.text(apart), "theirs\n");
    assert_eq!(
        repo.git(&["show", &format!("{stash}^3:\u{d55c}.md")]),
        "mine"
    );
}

/// Committed apart, as on Linux: a Mac's Git lists the same file once more as a new one.
#[cfg(target_os = "macos")]
#[test]
fn a_file_that_git_has_under_two_names_is_put_aside_under_neither() {
    let apart = "\u{1112}\u{1161}\u{11ab}.md";
    let repo = Planted::new("left-twice", &[("a.md", "a\n")]);
    repo.write(apart, "one\n");
    let on_linux = ["-c", "core.precomposeunicode=false"];
    repo.git(&[&on_linux[..], &["add", "."]].concat());
    repo.git(&[&on_linux[..], &["commit", "-q", "-m", "apart"]].concat());
    repo.write(apart, "mine\n");
    let why = repo.no_stash();
    let is_named = |why: &BranchRefusal| {
        matches!(why, BranchRefusal::NotStashable { files, because }
            if files.len() == 1 && *because == NotStashable::InPlaceOfCommitted)
    };
    assert!(is_named(&why), "{why:?}");
}

/// Outside the folders a sparse checkout lays out, where Git writes over a file all the same.
#[test]
fn a_file_outside_a_sparse_checkout_stands_in_the_way() {
    for (name, text) in [("밖/b.md", "edited\n"), ("밖/new.md", "mine\n")] {
        let repo = Planted::new("left-sparse", &[("안/a.md", "a\n"), ("밖/b.md", "b\n")]);
        repo.branch_with(
            FEATURE,
            &[("밖/b.md", "theirs\n"), ("밖/new.md", "theirs\n")],
        );
        repo.git(&["sparse-checkout", "set", "--cone", "안"]);
        assert_eq!(repo.text("밖/b.md"), "(none)");
        repo.write(name, text);
        let why = repo.no_way(Goal::Branch(FEATURE.into()), ChangesGo::Bring);
        let BranchRefusal::InWay {
            changed,
            new,
            ignored,
        } = why
        else {
            panic!("{why:?}");
        };
        assert_eq!([changed, new, ignored].concat(), names(&[name]));
        fs::remove_file(repo.work.join(name)).unwrap();
        assert_eq!(repo.switch(FEATURE, ChangesGo::Bring), switched(FEATURE));
    }
}

#[test]
fn an_edit_git_was_told_to_pass_over_is_named() {
    for mark in ["--skip-worktree", "--assume-unchanged"] {
        let repo = Planted::new("left-marked", &[("conf", "one\n"), ("a.md", "a\n")]);
        repo.branch_with(FEATURE, &[("conf", "theirs\n")]);
        repo.write("a.md", "for a stash\n");
        let stash = repo.stash();
        repo.git(&["update-index", mark, "conf"]);
        repo.write("conf", "my own\n");
        let why = repo.no_way(Goal::Branch(FEATURE.into()), ChangesGo::Bring);
        assert_eq!(why, in_way(&["conf"], &[], &[]), "{mark}");
        let why = repo.no_way(Goal::Branch(FEATURE.into()), ChangesGo::Stash);
        let hidden = BranchRefusal::NotStashable {
            files: names(&["conf"]),
            because: NotStashable::HiddenEdit,
        };
        assert_eq!(why, hidden, "{mark}");
        // The stash is of another file, so the mark and the edit stay.
        assert_eq!(repo.give_back(&stash), returned());
        assert_eq!(repo.text("conf"), "my own\n");
        let is_marked = repo.git(&["ls-files", "-v", "conf"]);
        assert!(!is_marked.starts_with('H'), "{is_marked}");
    }
}

#[test]
fn a_mark_that_an_act_would_take_away_is_a_reason_to_refuse() {
    let marked = || BranchRefusal::Marked {
        files: names(&["conf"]),
    };
    for mark in ["--skip-worktree", "--assume-unchanged"] {
        let repo = Planted::new("left-mark", &[("conf", "one\n")]);
        repo.write("conf", "stashed\n");
        let stash = repo.stash();
        repo.git(&["update-index", mark, "conf"]);
        assert_eq!(repo.no_return(&stash), marked(), "{mark}");

        // Staged first, and marked then.
        let repo = Planted::new("left-mark", &[("conf", "one\n")]);
        repo.write("conf", "staged\n");
        repo.git(&["add", "conf"]);
        repo.git(&["update-index", mark, "conf"]);
        assert_eq!(repo.no_stash(), marked(), "{mark}");
    }
}

#[test]
fn a_file_only_announced_is_named_where_a_branch_has_it() {
    let repo = Planted::new("left-announced", &[("a.md", "a\n")]);
    repo.branch_with(FEATURE, &[("새 것.md", "theirs\n")]);
    repo.write("새 것.md", "mine\n");
    repo.git(&["add", "-N", "새 것.md"]);
    let why = repo.no_way(Goal::Branch(FEATURE.into()), ChangesGo::Bring);
    assert_eq!(why, in_way(&["새 것.md"], &[], &[]));
}

/// Git may take it for another file under a new name, and may not find it on disk.
#[test]
fn a_file_only_announced_is_never_put_aside() {
    let repo = Planted::new("left-announced", &[("a.md", "one text\n"), ("b.md", "b\n")]);
    let announced = || BranchRefusal::NotStashable {
        files: names(&["새 것.md"]),
        because: NotStashable::OnlyAnnounced,
    };
    repo.write("b.md", "edited\n");
    fs::rename(repo.work.join("a.md"), repo.work.join("새 것.md")).unwrap();
    repo.git(&["add", "-N", "새 것.md"]);
    assert_eq!(repo.no_stash(), announced());
    fs::remove_file(repo.work.join("새 것.md")).unwrap();
    assert_eq!(repo.no_stash(), announced());
}

#[test]
fn a_staged_new_file_that_was_deleted_stays_deleted() {
    let repo = Planted::new("left-deleted", &[("a.md", "a\n")]);
    repo.write("새 것.md", "staged\n");
    repo.git(&["add", "."]);
    fs::remove_file(repo.work.join("새 것.md")).unwrap();
    let before = repo.everything();
    let stash = repo.stash();
    assert_eq!(
        repo.git(&["show", &format!("{stash}^2:새 것.md")]),
        "staged"
    );
    assert_eq!(repo.give_back(&stash), returned());
    assert_eq!(repo.everything(), before);
}
