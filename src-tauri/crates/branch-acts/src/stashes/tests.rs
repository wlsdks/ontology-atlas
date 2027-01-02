//! Changes put aside and brought back, over real repositories.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "it makes and reads a repository with the plain Git"
)]

use std::fs;

use act_door::Became;
use git_calls::test_git::a_turn;

use super::returning::{StashKept, StashReturned};
use super::*;
use crate::refusal::NotStashable;
#[cfg(unix)]
use crate::test_support::git_in;
use crate::test_support::{Planted, names, returned, run_in, write_in};

#[cfg(unix)]
mod at_random;
mod converted;
#[cfg(unix)]
mod git_ended;
mod left_aside;
#[cfg(unix)]
mod others_meanwhile;
#[cfg(unix)]
mod putting_aside;
#[cfg(unix)]
mod unreadable;

const NOTE: &str = "문서/새 노트.md";

fn in_way(changed: &[&str], new: &[&str], ignored: &[&str]) -> BranchRefusal {
    BranchRefusal::InWay {
        changed: names(changed),
        new: names(new),
        ignored: names(ignored),
    }
}

/// Every kind of change there is.
fn with_changes(label: &str) -> Planted {
    let files = [
        (NOTE, "one\n"),
        ("b.md", "b\n"),
        ("지울 것.md", "x\n"),
        (".gitignore", ".env\n"),
    ];
    let repo = Planted::new(label, &files);
    repo.write(NOTE, "staged\n");
    repo.git(&["add", NOTE]);
    repo.write(NOTE, "staged and edited\n");
    repo.write("b.md", "edited\n");
    repo.git(&["rm", "-q", "지울 것.md"]);
    repo.write("더한 것.md", "added\n");
    repo.git(&["add", "더한 것.md"]);
    repo.write("새 폴더/새 것.md", "new\n");
    repo.write(".env", "SECRET");
    repo
}

#[test]
fn everything_put_aside_comes_back_staged_as_it_was() {
    let repo = with_changes("stash-round");
    let before = repo.everything();
    let stash = repo.stash();
    assert_eq!(repo.git(&["status", "--porcelain"]), "");
    assert_eq!(repo.text(".env"), "SECRET");
    assert_eq!(repo.give_back(&stash), returned());
    assert_eq!(repo.everything(), before);

    let gone = BranchRefusal::StashGone {
        stash: stash.clone(),
    };
    assert_eq!(repo.no_return(&stash), gone);
}

#[test]
fn a_stash_has_the_typed_name_whatever_is_in_it() {
    let repo = Planted::new("stash-name", &[(NOTE, "one\n")]);
    let subject = || repo.git(&["log", "-g", "-1", "--format=%gs", "refs/stash", "--"]);
    for (typed, listed) in [
        (Some("급한 일 --all"), "On main: 급한 일 --all"),
        (Some("-q"), "On main: -q"),
    ] {
        repo.write(NOTE, listed);
        assert!(matches!(
            repo.stash_as(typed),
            Became::Done(StashMade::Made { .. })
        ));
        assert_eq!(subject(), listed);
    }
    repo.write(NOTE, "unnamed");
    repo.stash();
    assert!(subject().starts_with("WIP on main: "));
    assert_eq!(one_line(" a\n\tb\u{0}c  "), "a b c");
}

#[test]
fn nothing_to_put_aside_makes_no_stash() {
    let repo = Planted::new(
        "stash-nothing",
        &[(NOTE, "one\n"), (".gitignore", ".env\n")],
    );
    repo.write(".env", "SECRET");
    test_git_settings::repository(&repo.work.join("다른 저장소"), &test_git_settings::TESTER);
    assert_eq!(repo.no_stash(), BranchRefusal::NothingToStash);
    let unborn = Planted::unborn("stash-unborn");
    unborn.write(NOTE, "one\n");
    assert_eq!(unborn.no_stash(), BranchRefusal::NoCommit);
}

/// Git's own stash takes each of these away for good, or can never give it back.
#[test]
fn what_git_would_lose_is_never_put_aside() {
    let files = [
        (NOTE, "one\n"),
        ("폴더/a.md", "a\n"),
        (".gitignore", "*.env\n"),
        ("c.md", "c\n"),
    ];
    let refused = |label: &str, because, file: &str, change: &dyn Fn(&Planted)| {
        let repo = Planted::new(label, &files);
        repo.write("other.md", "new\n");
        change(&repo);
        let files = names(&[file]);
        assert_eq!(
            repo.no_stash(),
            BranchRefusal::NotStashable { files, because },
            "{label}"
        );
    };
    refused("lose-hidden", NotStashable::HiddenEdit, NOTE, &|repo| {
        repo.git(&["update-index", "--assume-unchanged", NOTE]);
        repo.write(NOTE, "hidden\n");
    });
    refused(
        "lose-announced",
        NotStashable::OnlyAnnounced,
        "새 것.md",
        &|repo| {
            repo.write("새 것.md", "new\n");
            repo.git(&["add", "-N", "새 것.md"]);
        },
    );
    let in_place = NotStashable::InPlaceOfCommitted;
    refused("lose-folder", in_place, "c.md/", &|repo| {
        fs::remove_file(repo.work.join("c.md")).unwrap();
        repo.write("c.md/새 것.md", "new\n");
    });
    refused("lose-ignored", in_place, "c.md/", &|repo| {
        fs::remove_file(repo.work.join("c.md")).unwrap();
        repo.write("c.md/a.env", "SECRET");
    });
    refused("lose-file", in_place, "폴더", &|repo| {
        fs::remove_dir_all(repo.work.join("폴더")).unwrap();
        repo.write("폴더", "a file\n");
    });
    refused("lose-untracked", in_place, "c.md", &|repo| {
        repo.git(&["rm", "-q", "--cached", "c.md"]);
    });
    #[cfg(unix)]
    refused("lose-link", in_place, "폴더", &|repo| {
        fs::remove_dir_all(repo.work.join("폴더")).unwrap();
        std::os::unix::fs::symlink("/", repo.work.join("폴더")).unwrap();
    });
}

#[test]
fn one_new_file_in_the_way_of_three_is_named_and_none_is_written() {
    let repo = Planted::new("return-one", &[(NOTE, "one\n")]);
    for name in ["가 1.md", "나 2.md", "다 3.md"] {
        repo.write(name, "stashed\n");
    }
    let stash = repo.stash();
    repo.write("나 2.md", "mine\n");
    assert_eq!(repo.no_return(&stash), in_way(&[], &["나 2.md"], &[]));

    // Under a rule that ignores it, Git itself replaces a staged one without a word.
    repo.commit(&[(".gitignore", "나*\n")]);
    assert_eq!(repo.no_return(&stash), in_way(&[], &[], &["나 2.md"]));
    // The same text is in the way too: Git refuses it.
    repo.write("나 2.md", "stashed\n");
    assert_eq!(repo.no_return(&stash), in_way(&[], &[], &["나 2.md"]));
    fs::remove_file(repo.work.join("나 2.md")).unwrap();
    assert_eq!(repo.give_back(&stash), returned());
}

#[test]
fn an_ignored_file_in_the_way_of_a_staged_new_one_keeps_its_bytes() {
    let repo = Planted::new("return-ignored", &[(NOTE, "one\n")]);
    repo.write(".env", "theirs");
    repo.git(&["add", ".env"]);
    let stash = repo.stash();
    repo.commit(&[(".gitignore", ".env\n")]);
    repo.write(".env", "SECRET");
    assert_eq!(repo.no_return(&stash), in_way(&[], &[], &[".env"]));
    // A folder of that name, or a file where a folder has to be.
    fs::remove_file(repo.work.join(".env")).unwrap();
    repo.write(".env/a", "SECRET");
    assert_eq!(repo.no_return(&stash), in_way(&[], &[], &[".env/"]));
}

#[test]
fn a_return_over_changes_or_other_commits_names_the_files() {
    let repo = Planted::new("return-clash", &[(NOTE, "one\n"), ("b.md", "b\n")]);
    repo.write(NOTE, "stashed\n");
    repo.write("새 것.md", "stashed\n");
    let stash = repo.stash();

    repo.write(NOTE, "mine\n");
    assert_eq!(repo.no_return(&stash), in_way(&[NOTE], &[], &[]));
    repo.git(&["checkout", "-q", "--", NOTE]);
    repo.git(&["update-index", "--assume-unchanged", NOTE]);
    repo.write(NOTE, "hidden\n");
    assert_eq!(repo.no_return(&stash), in_way(&[NOTE], &[], &[]));
    repo.git(&["update-index", "--no-assume-unchanged", NOTE]);
    repo.git(&["checkout", "-q", "--", NOTE]);

    let clash = |file: &str| BranchRefusal::Clash {
        files: names(&[file]),
    };
    repo.commit(&[(NOTE, "committed\n")]);
    assert_eq!(repo.no_return(&stash), clash(NOTE));
    repo.git(&["reset", "-q", "--hard", "HEAD~1"]);
    repo.commit(&[("새 것.md", "committed\n")]);
    assert_eq!(repo.no_return(&stash), clash("새 것.md"));
    repo.git(&["reset", "-q", "--hard", "HEAD~1"]);

    // Changes elsewhere stay as they are.
    repo.commit(&[("c.md", "c\n")]);
    repo.write("b.md", "mine\n");
    assert_eq!(repo.give_back(&stash), returned());
    assert_eq!(
        [repo.text("b.md"), repo.text(NOTE)],
        ["mine\n", "stashed\n"]
    );
}

#[test]
fn a_stash_whose_staging_cannot_return_stays_on_the_list() {
    let lines = |five: &str, nine: &str| format!("1\n2\n3\n4\n{five}\n6\n7\n8\n{nine}\n");
    let repo = Planted::new("return-staging", &[(NOTE, &lines("5", "9"))]);
    repo.write(NOTE, &lines("staged", "9"));
    repo.git(&["add", NOTE]);
    repo.write(NOTE, &lines("5", "edited"));
    let stash = repo.stash();
    repo.commit(&[(NOTE, &lines("committed", "9"))]);

    let kept = StashReturned::Returned {
        kept: Some(StashKept::StagingNotRestored),
        rewritten: Some(Vec::new()),
    };
    assert_eq!(repo.give_back(&stash), Became::Done(kept));
    assert_eq!(repo.text(NOTE), lines("committed", "edited"));
    assert_eq!(repo.stashes(), [stash]);
}

/// Git takes the staged text here away when it then finds that the stash does not fit.
#[test]
fn a_stash_with_staged_text_does_not_return_over_other_staged_text() {
    let repo = Planted::new("return-staged-here", &[(NOTE, "one\n"), ("b.md", "b\n")]);
    repo.write(NOTE, "stashed\n");
    repo.git(&["add", NOTE]);
    let stash = repo.stash();
    repo.write("b.md", "staged here\n");
    repo.git(&["add", "b.md"]);
    repo.write("b.md", "and edited on\n");
    let files = names(&["b.md"]);
    assert_eq!(repo.no_return(&stash), BranchRefusal::StagedHere { files });
}

#[test]
fn a_dropped_stash_is_stored_again_by_its_hash() {
    let repo = with_changes("drop-round");
    let first = repo.stash();
    repo.write(NOTE, "second\n");
    let second = repo.stash();
    let dropped = Became::Done(StashDropped::Dropped {
        stash: first.clone(),
    });
    assert_eq!(repo.drop_stash(&first), dropped);
    assert_eq!(repo.stashes(), std::slice::from_ref(&second));
    let gone = BranchRefusal::StashGone {
        stash: first.clone(),
    };
    assert_eq!(
        repo.drop_stash(&first),
        Became::Done(StashDropped::Refused { why: gone })
    );

    let restored = || {
        Became::Done(StashRestored::Restored {
            stash: first.clone(),
        })
    };
    assert_eq!(repo.restore(&first), restored());
    assert_eq!(repo.stashes(), [first.clone(), second.clone()]);
    // A second press puts no second one there.
    assert_eq!(repo.restore(&first), restored());
    assert_eq!(repo.stashes(), [first.clone(), second]);
    let subject = repo.git(&["log", "-g", "-1", "--format=%gs", "refs/stash", "--"]);
    assert!(subject.starts_with("WIP on main: "), "{subject}");
    assert_eq!(repo.give_back(&first), returned());
}

#[test]
fn only_the_hash_of_a_stash_names_one() {
    let repo = with_changes("drop-names");
    let stash = repo.stash();
    let base = repo.head();
    let before = repo.everything();
    for name in [
        "stash@{0}",
        "--all",
        "refs/stash",
        "",
        &stash[..12],
        base.as_str(),
    ] {
        let why = BranchRefusal::StashGone { stash: name.into() };
        let refused = StashDropped::Refused { why: why.clone() };
        assert_eq!(repo.drop_stash(name), Became::Done(refused), "{name}");
        let refused = StashRestored::Refused { why: why.clone() };
        assert_eq!(repo.restore(name), Became::Done(refused), "{name}");
        assert_eq!(repo.no_return(name), why, "{name}");
    }
    assert_eq!(repo.everything(), before);
}

/// Anyone can make a commit that looks like a stash, and an agent can be told to store it.
#[test]
fn a_stash_someone_made_up_writes_nothing_into_git_or_outside() {
    let repo = Planted::new("return-made-up", &[(NOTE, "one\n")]);
    let hash = repo.git(&["hash-object", "-w", NOTE]);
    let entry = |mode: &str, kind: &str, id: &str, name: &str| {
        let file = repo.dir.join("entry");
        fs::write(&file, format!("{mode} {kind} {id}\t{name}\n")).unwrap();
        let mut git = std::process::Command::new("git");
        git.arg("mktree").current_dir(&repo.work);
        let out = git.stdin(fs::File::open(file).unwrap()).output().unwrap();
        assert!(out.status.success());
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    };
    let base = repo.head();
    let index = repo.git(&["commit-tree", "HEAD^{tree}", "-p", &base, "-m", "index"]);
    for name in [".git", "..", ".GIT"] {
        let tree = entry(
            "040000",
            "tree",
            &entry("100755", "blob", &hash, "post-checkout"),
            name,
        );
        let new = repo.git(&["commit-tree", &tree, "-m", "new"]);
        let parents = ["-p", &base, "-p", &index, "-p", &new];
        let made_up = [
            &["commit-tree", "HEAD^{tree}"],
            &parents[..],
            &["-m", "made up"],
        ]
        .concat();
        let stash = repo.git(&made_up);
        repo.git(&["stash", "store", &stash]);
        let before = repo.everything();
        let went = repo.give_back(&stash);
        assert!(
            !matches!(went, Became::Done(StashReturned::Returned { .. })),
            "{name}: {went:?}"
        );
        assert_eq!(repo.everything(), before);
        assert!(!repo.work.join(".git/post-checkout").exists());
        assert!(!repo.dir.join("post-checkout").exists());
    }
}

#[test]
fn a_return_waits_for_a_merge_and_starts_no_program_of_the_repository() {
    let repo = Planted::new(
        "return-merge",
        &[(NOTE, "one\n"), (".gitattributes", "*.md merge=own\n")],
    );
    repo.branch_with("other", &[(NOTE, "theirs\n")]);
    repo.write(NOTE, "stashed\n");
    let stash = repo.stash();
    repo.commit(&[(NOTE, "ours\n")]);
    let ran = repo.dir.join("ran");
    let program = format!("touch '{}'", ran.display());
    test_git_settings::set(&repo.work, &[("merge.own.driver", &program)]);
    let clash = BranchRefusal::Clash {
        files: names(&[NOTE]),
    };
    assert_eq!(repo.no_return(&stash), clash);
    assert!(!ran.exists());
    assert!(
        !run_in(
            &repo.work,
            &["-c", "merge.own.driver=false", "merge", "-q", "other"]
        )
        .status
        .success()
    );
    assert!(matches!(
        repo.no_return(&stash),
        BranchRefusal::Unfinished { .. }
    ));
}

/// Git resets as it stages what returns, and first notes in `ORIG_HEAD` where the branch stands.
#[test]
fn a_stash_neither_goes_nor_returns_where_git_would_write_over_another_branch() {
    let repo = with_changes("stash-noted-over");
    repo.git(&["branch", "mine"]);
    let over = BranchRefusal::NotedOver {
        file: ".git/ORIG_HEAD".into(),
        branch: "mine".into(),
    };
    let stands_for_mine = || repo.git(&["symbolic-ref", "ORIG_HEAD", "refs/heads/mine"]);
    stands_for_mine();
    assert_eq!(repo.no_stash(), over);
    fs::remove_file(repo.work.join(".git/ORIG_HEAD")).unwrap();
    let stash = repo.stash();
    repo.commit(&[("c.md", "c\n")]);
    stands_for_mine();
    assert_eq!(repo.no_return(&stash), over);
}

#[test]
fn a_stash_is_brought_back_into_another_worktree() {
    let repo = with_changes("return-worktree");
    let stash = repo.stash();
    let there = repo.dir.join("다른 폴더");
    repo.git(&[
        "worktree",
        "add",
        "-q",
        "-b",
        "other",
        there.to_str().unwrap(),
    ]);
    let one = OneStash::of(there.as_path().into(), &stash);
    let _scope = granted_vault::EnforcedScope::as_the_app(&there, &[]);
    write_in(&there, "b.md", "mine\n");
    let Err(Halted::Refused(why)) = one.returnable() else {
        panic!("a change there is in the way");
    };
    assert_eq!(why, in_way(&["b.md"], &[], &[]));
    write_in(&there, "b.md", "b\n");
    let returnable = one.returnable().unwrap();
    assert_eq!(one.give_back(&a_turn(), &returnable), returned());
    assert_eq!(
        fs::read_to_string(there.join(NOTE)).unwrap(),
        "staged and edited\n"
    );
    assert_eq!(repo.text(NOTE), "one\n");
}

/// Somebody new to Git has told it no name. The runs of a test have none to fall back on either.
#[test]
fn a_person_git_knows_no_name_of_can_do_all_of_it() {
    use crate::switching::{ChangesGo, Goal};
    use crate::test_support::{stashed_on_the_way, switched};

    let repo = with_changes("nameless");
    repo.git(&["branch", "other"]);
    for key in ["user.name", "user.email"] {
        repo.git(&["config", "--unset", key]);
    }
    assert!(!run_in(&repo.work, &["commit", "-qm", "x"]).status.success());
    let before = repo.everything().files;
    let new = Goal::NewHere("새것".into());
    assert_eq!(repo.go(new, ChangesGo::Bring), switched("새것"));
    let stash = stashed_on_the_way(repo.switch("other", ChangesGo::Stash));
    assert!(matches!(
        repo.drop_stash(&stash),
        Became::Done(StashDropped::Dropped { .. })
    ));
    assert!(matches!(
        repo.restore(&stash),
        Became::Done(StashRestored::Restored { .. })
    ));
    assert_eq!(repo.switch("main", ChangesGo::Bring), switched("main"));
    assert_eq!(repo.give_back(&stash), returned());
    assert_eq!(repo.everything().files, before);
    let stash = repo.stash();
    let person = repo.git(&["log", "-1", "--format=%an <%ae>", &stash]);
    assert_eq!(person, "git stash <git@stash>");
}
