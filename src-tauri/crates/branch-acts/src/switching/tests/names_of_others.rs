//! Names come from anyone who can push: none may act as an option, a commit or a place in a log.

use super::*;

/// `repo` with a remote that has these branches, all at its own commit.
fn with_origin(repo: &Planted, branches: &[&str]) {
    let origin = repo.dir.join("origin.git");
    let origin = origin.to_str().unwrap();
    git_in(&repo.dir, &["init", "-q", "--bare", "-b", "main", origin]);
    repo.git(&["remote", "add", "origin", origin]);
    for branch in branches {
        // No push makes one of these names, and a fetch brings them all the same.
        let made = ["update-ref", &format!("refs/heads/{branch}"), &repo.head()];
        repo.git(&["push", "-q", "origin", "HEAD:refs/heads/main"]);
        git_in(&repo.dir.join("origin.git"), &made);
    }
    repo.git(&["fetch", "-q", "origin"]);
}

#[test]
fn a_branch_of_the_remote_is_made_under_its_name_and_follows_it() {
    let repo = Planted::new("remote", &[(NOTE, "one\n")]);
    repo.commit(&[(NOTE, "two\n")]);
    with_origin(&repo, &[FEATURE, "main"]);
    repo.git(&["reset", "-q", "--hard", "HEAD~1"]);
    repo.write("새 것.md", "mine\n");
    // A tag and a local name spelt as the remote's do not decide which commit it is.
    repo.git(&["tag", &format!("origin/{FEATURE}")]);
    repo.git(&["branch", &format!("origin/{FEATURE}")]);

    assert_eq!(
        repo.go(of_origin(FEATURE), ChangesGo::Bring),
        switched(FEATURE)
    );
    assert_eq!(repo.text(NOTE), "two\n");
    assert_eq!(repo.text("새 것.md"), "mine\n");
    let follows = repo.git(&["rev-parse", "--symbolic-full-name", "@{upstream}"]);
    assert_eq!(follows, format!("refs/remotes/origin/{FEATURE}"));

    let taken = BranchRefusal::NameTaken {
        branch: "main".into(),
    };
    assert_eq!(repo.no_way(of_origin("main"), ChangesGo::Bring), taken);
    let gone = BranchRefusal::BranchGone {
        branch: "없는것".into(),
    };
    assert_eq!(repo.no_way(of_origin("없는것"), ChangesGo::Bring), gone);
}

#[test]
fn a_name_that_git_reads_as_something_else_goes_nowhere() {
    let repo = Planted::new("names", &[(NOTE, "one\n")]);
    with_origin(&repo, &["-f", "--detach", "HEAD"]);
    let head = repo.head();
    for name in [
        "-f",
        "--detach",
        "HEAD",
        "@{-1}",
        "a b",
        "a\nb",
        head.as_str(),
        "",
    ] {
        let not_allowed = BranchRefusal::NameNotAllowed {
            name: name.replace('\n', ""),
        };
        for to in [new_here(name), of_origin(name), Goal::Branch(name.into())] {
            assert_eq!(repo.no_way(to, ChangesGo::Bring), not_allowed, "{name:?}");
        }
    }
    for remote in ["-f", "../heads", "", "origin/..", "없는것"] {
        let to = Goal::OfRemote {
            remote: remote.into(),
            branch: "새것".into(),
        };
        let gone = BranchRefusal::BranchGone {
            branch: "새것".into(),
        };
        assert_eq!(repo.no_way(to, ChangesGo::Bring), gone, "{remote:?}");
    }
    // A tag is no branch.
    repo.git(&["tag", "표시"]);
    let gone = BranchRefusal::BranchGone {
        branch: "표시".into(),
    };
    let to = Goal::Branch("표시".into());
    assert_eq!(repo.no_way(to, ChangesGo::Bring), gone);
}

#[test]
fn a_name_that_is_taken_or_leaves_no_room_names_the_branch_that_has_it() {
    let repo = Planted::new("taken", &[(NOTE, "one\n")]);
    repo.git(&["branch", FEATURE]);
    let already = BranchRefusal::AlreadyHere {
        branch: "main".into(),
    };
    let to = Goal::Branch("main".into());
    assert_eq!(repo.no_way(to, ChangesGo::Bring), already);
    for name in [FEATURE, "기능", "기능/결제/둘"] {
        let taken = BranchRefusal::NameTaken {
            branch: FEATURE.into(),
        };
        assert_eq!(
            repo.no_way(new_here(name), ChangesGo::Bring),
            taken,
            "{name}"
        );
    }
    let folds_case = repo.work.join(".GIT").exists();
    let went = repo.go(new_here("MAIN"), ChangesGo::Bring);
    let is_refused = matches!(went, Became::Done(BranchSwitched::Refused { .. }));
    assert_eq!(is_refused, folds_case);
    assert_eq!(
        repo.go(new_here("기능2"), ChangesGo::Bring),
        switched("기능2")
    );
}

/// The page sends what was typed; a Mac may send a syllable as its letters.
#[test]
fn a_new_name_is_kept_in_one_spelling() {
    use shown_changes::test_support::{APART, WHOLE};
    let repo = Planted::new("spelling", &[(NOTE, "one\n")]);
    let here = repo.here();
    let input = serde_json::json!({
        "vaultPath": repo.work,
        "name": APART,
        "start": { "kind": "here" },
        "seen": { "branch": here.branch, "head": here.head },
    });
    let way = Way::of_new(serde_json::from_value(input).unwrap());
    assert_eq!(go_way(&way), switched(WHOLE));
}

/// Git needs a rule that brings the remote's branches here before a branch can follow one.
#[test]
fn a_branch_that_cannot_follow_leaves_nothing_behind() {
    let repo = Planted::new("no-rule", &[(NOTE, "one\n")]);
    with_origin(&repo, &[FEATURE]);
    repo.git(&["config", "--unset", "remote.origin.fetch"]);
    let before = repo.everything();
    let went: Ended<BranchSwitched> = repo.go(of_origin(FEATURE), ChangesGo::Bring);
    assert_eq!(went, Became::NotDone(BranchActFailure::GitStopped));
    assert_eq!(repo.everything(), before);
}

/// As in a clone without all its content: Git would ask the remote on the way, and stop there.
#[test]
fn a_file_whose_text_is_not_on_this_computer_is_named() {
    let repo = Planted::new("not-here", &[(NOTE, "one\n")]);
    repo.branch_with(FEATURE, &[("큰 파일.md", "theirs\n"), ("b.md", "b\n")]);
    repo.lose(&format!("{FEATURE}:큰 파일.md"));
    let not_fetched = BranchRefusal::NotFetched {
        files: names(&["큰 파일.md"]),
    };
    for changes in [ChangesGo::Bring, ChangesGo::Stash] {
        let to = Goal::Branch(FEATURE.into());
        assert_eq!(repo.no_way(to, changes), not_fetched);
    }

    repo.write("새 것.md", "stashed\n");
    let stash = repo.stash();
    repo.lose(&format!("{stash}^3:새 것.md"));
    let not_fetched = BranchRefusal::NotFetched {
        files: names(&["새 것.md"]),
    };
    assert_eq!(repo.no_return(&stash), not_fetched);
}
