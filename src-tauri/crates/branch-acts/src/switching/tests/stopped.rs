//! Git refuses at the last moment, or is ended on the way.

use std::os::unix::fs::PermissionsExt;

use git_calls::test_git::a_turn;

use super::*;

/// A clash: `NOTE` is changed here and on the other branch.
fn clashing(label: &str) -> Planted {
    let repo = Planted::new(label, &[(NOTE, "one\n"), ("a.md", "a\n")]);
    repo.branch_with(FEATURE, &[(NOTE, "theirs\n"), ("a.md", "theirs\n")]);
    repo.write(NOTE, "mine\n");
    repo.write("새 것.md", "new\n");
    repo
}

#[test]
fn what_was_put_aside_is_put_back_when_git_then_refuses() {
    let repo = clashing("stopped-back");
    repo.git(&["add", NOTE]);
    repo.write(NOTE, "mine, edited on\n");
    let before = repo.everything();
    let went = repo.beside("switch", "exit 1", || {
        repo.switch(FEATURE, ChangesGo::Stash)
    });
    assert_eq!(went, Became::NotDone(BranchActFailure::GitStopped));
    assert_eq!(repo.everything(), before);
}

#[test]
fn a_new_branch_goes_again_when_git_then_refuses() {
    let repo = clashing("stopped-new");
    let commit = repo.git(&["rev-parse", FEATURE]);
    let before = repo.everything();
    let to = Goal::NewAt {
        name: "새것".into(),
        commit,
    };
    let went = repo.beside("switch", "exit 1", || repo.go(to, ChangesGo::Stash));
    assert_eq!(went, Became::NotDone(BranchActFailure::GitStopped));
    assert_eq!(repo.everything(), before);
}

#[test]
fn a_file_written_as_git_refuses_leaves_the_stash_to_be_named() {
    let repo = clashing("stopped-kept");
    // Someone writes a file where the stash has one, just before Git refuses.
    let body = format!("printf later > '{}/새 것.md'; exit 1", repo.work.display());
    let went = repo.beside("switch", &body, || repo.switch(FEATURE, ChangesGo::Stash));
    let stash = repo.stashes().remove(0);
    // Whether that file is Git's or someone's is not known here.
    let unclear = BranchSwitched::Unclear {
        stash: stash.clone(),
        here: Some(repo.here()),
    };
    assert_eq!(went, Became::Done(unclear));
    assert_eq!(repo.here().branch.as_deref(), Some("main"));
    assert_eq!(repo.text("새 것.md"), "later");
    assert_eq!(repo.git(&["show", &format!("{stash}^3:새 것.md")]), "new");
    assert_eq!(repo.git(&["show", &format!("{stash}:{NOTE}")]), "mine");
}

#[test]
fn a_switch_ended_on_the_way_names_the_stash_whatever_git_got_to() {
    for (body, is_there) in [
        ("git \"$@\" >/dev/null 2>&1; kill -9 $$", true),
        ("kill -9 $$", false),
    ] {
        let repo = clashing("stopped-killed");
        let went = repo.beside("switch", body, || repo.switch(FEATURE, ChangesGo::Stash));
        let stash = repo.stashes().remove(0);
        if is_there {
            // It moved the files and the branch, which can be told by looking.
            assert_eq!(stashed_on_the_way(went), stash);
        } else {
            let unclear = BranchSwitched::Unclear {
                stash: stash.clone(),
                here: Some(repo.here()),
            };
            assert_eq!(went, Became::Done(unclear));
        }
        assert_eq!(repo.git(&["show", &format!("{stash}:{NOTE}")]), "mine");
        assert_eq!(repo.git(&["show", &format!("{stash}^3:새 것.md")]), "new");
    }
}

/// Git goes on past a file it cannot write, and ends well.
#[test]
fn a_file_git_could_not_write_is_named() {
    let repo = Planted::new("stopped-half", &[("a.md", "a\n"), (NOTE, "one\n")]);
    repo.branch_with(FEATURE, &[("a.md", "theirs\n"), (NOTE, "theirs\n")]);
    let locked = repo.work.join("문서");
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o555)).unwrap();
    let went = repo.switch(FEATURE, ChangesGo::Bring);
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).unwrap();
    let switched = BranchSwitched::Switched {
        branch: FEATURE.into(),
        stash: None,
        is_hook_left_out: false,
        left_commit: None,
        not_written: Some(names(&[NOTE])),
    };
    assert_eq!(went, Became::Done(switched));
    assert_eq!(repo.text(NOTE), "one\n");
}

#[test]
fn another_git_that_writes_here_is_named_by_its_lock() {
    let repo = clashing("stopped-lock");
    repo.write(NOTE, "one\n");
    let lock = repo.work.join(".git/index.lock");
    let locked = || BranchRefusal::Locked {
        file: lock.to_string_lossy().into_owned(),
    };
    fs::write(&lock, "").unwrap();
    for changes in [ChangesGo::Bring, ChangesGo::Stash] {
        let why = repo.no_way(Goal::Branch(FEATURE.into()), changes);
        assert_eq!(why, locked());
    }
    assert_eq!(repo.no_stash(), locked());
    assert!(lock.exists());
}

/// Two presses, or an agent: the branch gone to moves after the look.
#[test]
fn a_branch_that_moved_since_the_look_is_not_gone_to() {
    let repo = Planted::new("stopped-tip", &[(NOTE, "one\n")]);
    repo.git(&["branch", FEATURE]);
    let way = repo.way(Goal::Branch(FEATURE.into()), ChangesGo::Bring);
    let ways = way.look().unwrap().unwrap();
    let next = repo.git(&["commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "next"]);
    repo.git(&["update-ref", &format!("refs/heads/{FEATURE}"), &next]);
    let before = repo.everything();
    let went = go(&a_turn(), &way, &ways, &|_| true);
    assert_eq!(went, Became::NotDone(BranchActFailure::Changed));
    assert_eq!(repo.everything(), before);
}

/// Git stops, and the stash cannot return either: the answer says what stopped the switch.
#[test]
fn a_stash_that_stays_says_why_there_was_no_switch() {
    let kept = |said: &str| {
        let repo = clashing("stopped-why");
        // Its own list is where the stash would leave from.
        let lock = repo.work.join(".git/refs/stash.lock");
        let body = format!(
            "printf '%s\\n' \"{said}\" >&2; : > '{}'; exit 1",
            lock.display()
        );
        let went = repo.beside("switch", &body, || repo.switch(FEATURE, ChangesGo::Stash));
        let _ = fs::remove_file(lock);
        match went {
            Became::Done(BranchSwitched::OnlyStashed { because, stash, .. }) => {
                assert_eq!(repo.stashes(), [stash]);
                assert_eq!(repo.text(NOTE), "mine\n");
                because
            }
            other => panic!("{other:?}"),
        }
    };
    assert_eq!(kept("error: something else"), NotSwitched::NotKnown);
    let full = "fatal: cannot create '문서/x': No space left on device";
    assert_eq!(kept(full), NotSwitched::DiskFull);
    let denied = "error: unable to create file 문서/새 노트.md: Permission denied";
    let unwritable = NotSwitched::Unwritable {
        files: names(&[NOTE]),
    };
    assert_eq!(kept(denied), unwritable);
    assert_eq!(
        kept("error: unable to unlink old '문서/새 노트.md': Permission denied"),
        unwritable
    );
}

#[test]
fn a_git_that_holds_what_is_checked_out_is_named_before_a_file_moves() {
    let repo = clashing("stopped-head");
    repo.write(NOTE, "one\n");
    let lock = repo.work.join(".git/HEAD.lock");
    fs::write(&lock, "").unwrap();
    for changes in [ChangesGo::Bring, ChangesGo::Stash] {
        let why = repo.no_way(Goal::Branch(FEATURE.into()), changes);
        let file = lock.to_string_lossy().into_owned();
        assert_eq!(why, BranchRefusal::Locked { file });
    }
}
