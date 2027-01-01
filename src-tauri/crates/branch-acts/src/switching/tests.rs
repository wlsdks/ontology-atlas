//! Branches made and gone to, over real repositories with Hangul and spaces in the names of their files.

use std::fs;

use act_door::Became;

use super::*;
use crate::refusal::{NotStashable, UnfinishedAct};
use crate::test_support::{
    Ended, Planted, git_in, go_way, names, run_in, stashed_on_the_way, switched, write_in,
};

mod asked_at_once;
mod left_behind;
mod names_of_others;
mod no_room;
mod not_written;
#[cfg(unix)]
mod stopped;

const NOTE: &str = "문서/새 노트.md";
const FEATURE: &str = "기능/결제";

fn new_here(name: &str) -> Goal {
    Goal::NewHere(name.into())
}

fn of_origin(branch: &str) -> Goal {
    Goal::OfRemote {
        remote: "origin".into(),
        branch: branch.into(),
    }
}

fn in_way(changed: &[&str], new: &[&str], ignored: &[&str]) -> BranchRefusal {
    BranchRefusal::InWay {
        changed: names(changed),
        new: names(new),
        ignored: names(ignored),
    }
}

#[test]
fn a_branch_made_here_moves_no_file_and_takes_every_change_along() {
    let repo = Planted::new("create-here", &[(NOTE, "one\n"), ("b.md", "b\n")]);
    repo.write(NOTE, "edited\n");
    repo.write("b.md", "staged\n");
    repo.git(&["add", "b.md"]);
    repo.write("b.md", "staged and edited\n");
    repo.write("새 것.md", "new\n");
    let (files, index) = (repo.everything().files, repo.git(&["ls-files", "-s"]));

    assert_eq!(
        repo.go(new_here(FEATURE), ChangesGo::Bring),
        switched(FEATURE)
    );
    assert_eq!(repo.everything().files, files);
    assert_eq!(repo.git(&["ls-files", "-s"]), index);
    assert_eq!(repo.git(&["symbolic-ref", "--short", "HEAD"]), FEATURE);
    assert_eq!(
        repo.git(&["config", "--get-regexp", "^core.bare"]).len(),
        15
    );
    assert!(
        !run_in(&repo.work, &["config", "--get-regexp", "^branch"])
            .status
            .success()
    );
    // As Git itself writes it, so its own way back works.
    repo.git(&["switch", "-q", "-"]);
    assert_eq!(repo.here().branch.as_deref(), Some("main"));
}

#[test]
fn a_branch_is_made_before_the_first_commit_and_from_a_commit_alone() {
    let repo = Planted::unborn("create-unborn");
    repo.write(NOTE, "one\n");
    repo.git(&["add", NOTE]);
    assert_eq!(
        repo.go(new_here(FEATURE), ChangesGo::Bring),
        switched(FEATURE)
    );
    assert_eq!(repo.here().branch.as_deref(), Some(FEATURE));
    assert_eq!(
        repo.git(&["diff", "--cached", "--name-only", "-z"]),
        format!("{NOTE}\0")
    );

    let commit = repo.commit(&[]);
    repo.git(&["switch", "-q", "--detach"]);
    assert_eq!(repo.here().branch, None);
    assert_eq!(
        repo.go(new_here("밖으로"), ChangesGo::Bring),
        switched("밖으로")
    );
    assert_eq!(repo.head(), commit);
}

#[test]
fn a_branch_made_at_another_commit_goes_there_and_follows_nothing() {
    let repo = Planted::new("create-at", &[(NOTE, "one\n")]);
    let first = repo.head();
    repo.commit(&[(NOTE, "two\n"), ("b.md", "b\n")]);
    repo.write("손댄.md", "mine\n");
    let at = |commit: &str| Goal::NewAt {
        name: "옛날".into(),
        commit: commit.into(),
    };
    let gone = "1".repeat(40);
    for commit in [gone.as_str(), "main", "HEAD~1", "--detach"] {
        let commit_gone = BranchRefusal::CommitGone {
            commit: commit.into(),
        };
        assert_eq!(repo.no_way(at(commit), ChangesGo::Bring), commit_gone);
    }
    assert_eq!(repo.go(at(&first), ChangesGo::Bring), switched("옛날"));
    assert_eq!(repo.text(NOTE), "one\n");
    assert_eq!(repo.text("b.md"), "(none)");
    assert_eq!(repo.text("손댄.md"), "mine\n");
}

#[test]
fn a_switch_brings_what_does_not_stand_in_its_way() {
    let repo = Planted::new("switch-bring", &[(NOTE, "one\n"), ("b.md", "b\n")]);
    repo.branch_with(FEATURE, &[("b.md", "theirs\n")]);
    repo.write(NOTE, "mine\n");
    repo.write("새 것.md", "new\n");
    assert_eq!(repo.switch(FEATURE, ChangesGo::Bring), switched(FEATURE));
    let text = [repo.text(NOTE), repo.text("새 것.md"), repo.text("b.md")];
    assert_eq!(text, ["mine\n", "new\n", "theirs\n"]);
}

#[test]
fn an_ignored_env_that_the_other_branch_has_is_named_and_keeps_its_bytes() {
    let repo = Planted::new("switch-env", &[(".gitignore", ".env\n빌드/\n")]);
    repo.branch_with(
        FEATURE,
        &[(".env", "theirs"), ("빌드/결과 1.txt", "theirs")],
    );
    repo.write(".env", "SECRET=mine");
    repo.write("빌드/결과 1.txt", "mine");
    for changes in [ChangesGo::Bring, ChangesGo::Stash] {
        let why = repo.no_way(Goal::Branch(FEATURE.into()), changes);
        assert_eq!(why, in_way(&[], &[], &[".env", "빌드/결과 1.txt"]));
    }
    assert_eq!(repo.text(".env"), "SECRET=mine");
}

#[test]
fn changes_that_clash_are_named_and_a_stash_makes_way() {
    let repo = Planted::new(
        "switch-clash",
        &[(NOTE, "one\n"), ("b.md", "b\n"), ("c.md", "c\n")],
    );
    let theirs = [
        (NOTE, "theirs\n"),
        ("b.md", "theirs\n"),
        ("새 것.md", "theirs\n"),
    ];
    repo.branch_with(FEATURE, &theirs);
    repo.write(NOTE, "mine\n");
    repo.write("b.md", "mine\n");
    repo.git(&["add", "b.md"]);
    repo.write("c.md", "mine\n");
    repo.write("새 것.md", "mine\n");
    let why = repo.no_way(Goal::Branch(FEATURE.into()), ChangesGo::Bring);
    assert_eq!(why, in_way(&["b.md", NOTE], &["새 것.md"], &[]));

    let stash = stashed_on_the_way(repo.switch(FEATURE, ChangesGo::Stash));
    assert_eq!(repo.stashes(), std::slice::from_ref(&stash));
    assert_eq!(repo.git(&["status", "--porcelain"]), "");
    assert_eq!(repo.text("새 것.md"), "theirs\n");
    assert_eq!(repo.git(&["show", &format!("{stash}:{NOTE}")]), "mine");
    assert_eq!(repo.git(&["show", &format!("{stash}^3:새 것.md")]), "mine");
}

#[test]
fn a_deleted_file_is_not_written_again_without_a_word() {
    let repo = Planted::new(
        "deleted",
        &[("a.md", "a\n"), ("gone.md", "g\n"), ("c.md", "c\n")],
    );
    repo.branch_with("other", &[("a.md", "theirs\n")]);
    repo.git(&["switch", "-q", "other"]);
    repo.git(&["rm", "-q", "gone.md"]);
    repo.commit(&[]);
    repo.git(&["switch", "-q", "main"]);
    for name in ["a.md", "gone.md", "c.md"] {
        fs::remove_file(repo.work.join(name)).unwrap();
    }
    let way = || Goal::Branch("other".into());
    assert_eq!(
        repo.no_way(way(), ChangesGo::Bring),
        in_way(&["a.md"], &[], &[])
    );
    assert!(!repo.work.join("a.md").exists());

    // One that the branch has as it was, or deletes too, stays deleted.
    repo.git(&["restore", "a.md"]);
    assert_eq!(repo.switch("other", ChangesGo::Bring), switched("other"));
    assert!(!repo.work.join("c.md").exists() && !repo.work.join("gone.md").exists());
    repo.git(&["restore", "c.md"]);
    repo.git(&["switch", "-q", "main"]);

    // A stash keeps the deletion, and gives it back.
    fs::remove_file(repo.work.join("a.md")).unwrap();
    let stash = stashed_on_the_way(repo.switch("other", ChangesGo::Stash));
    assert_eq!(repo.text("a.md"), "theirs\n");
    repo.git(&["switch", "-q", "main"]);
    repo.give_back(&stash);
    assert!(!repo.work.join("a.md").exists());
}

#[test]
fn a_stash_is_made_only_where_there_is_something_for_it() {
    let repo = Planted::new("switch-clean", &[(NOTE, "one\n")]);
    repo.branch_with(FEATURE, &[(NOTE, "theirs\n")]);
    // Git makes an empty stash for it.
    test_git_settings::repository(&repo.work.join("다른 저장소"), &test_git_settings::TESTER);
    assert_eq!(repo.switch(FEATURE, ChangesGo::Stash), switched(FEATURE));
    assert_eq!(repo.stashes(), Vec::<String>::new());
    assert!(repo.work.join("다른 저장소/.git").exists());
}

#[test]
fn a_hidden_edit_and_a_file_out_of_the_index_are_named_and_never_lost() {
    let repo = Planted::new("switch-hidden", &[(NOTE, "one\n"), ("나가.md", "in\n")]);
    repo.branch_with(FEATURE, &[("c.md", "theirs\n"), ("나가.md", "theirs\n")]);
    repo.git(&["update-index", "--assume-unchanged", NOTE]);
    repo.write(NOTE, "hidden\n");
    let not_stashable = |file: &str, because| BranchRefusal::NotStashable {
        files: names(&[file]),
        because,
    };
    let to = || Goal::Branch(FEATURE.into());
    repo.write("b.md", "new\n");
    let why = repo.no_way(to(), ChangesGo::Stash);
    assert_eq!(why, not_stashable(NOTE, NotStashable::HiddenEdit));
    repo.git(&["update-index", "--no-assume-unchanged", NOTE]);

    repo.git(&["rm", "-q", "--cached", "나가.md"]);
    repo.write("나가.md", "mine\n");
    let why = repo.no_way(to(), ChangesGo::Bring);
    assert_eq!(why, in_way(&["나가.md"], &["나가.md"], &[]));
    let why = repo.no_way(to(), ChangesGo::Stash);
    assert_eq!(
        why,
        not_stashable("나가.md", NotStashable::InPlaceOfCommitted)
    );
}

#[test]
fn nothing_happens_once_the_branch_or_the_commit_is_another_than_the_one_shown() {
    let repo = Planted::new("switch-moved", &[(NOTE, "one\n")]);
    repo.branch_with(FEATURE, &[(NOTE, "theirs\n")]);
    let asked = [Goal::Branch(FEATURE.into()), new_here("새것")];
    let ways = asked.map(|to| repo.way(to, ChangesGo::Bring));
    repo.commit(&[("b.md", "an agent's\n")]);
    let before = repo.everything();
    for way in &ways {
        let now = repo.here();
        let moved = BranchRefusal::Moved { now };
        assert_eq!(
            go_way(way),
            Became::Done(BranchSwitched::Refused { why: moved })
        );
    }
    assert_eq!(repo.everything(), before);
}

#[test]
fn a_branch_open_in_another_worktree_is_refused_with_its_folder() {
    let repo = Planted::new("switch-elsewhere", &[(NOTE, "one\n")]);
    let folder = repo.dir.join("다른 폴더");
    let folder = folder.to_str().unwrap();
    repo.git(&["worktree", "add", "-q", "-b", FEATURE, folder]);
    let why = || repo.no_way(Goal::Branch(FEATURE.into()), ChangesGo::Bring);
    let elsewhere = BranchRefusal::OpenElsewhere {
        branch: FEATURE.into(),
        // Git spells a folder with these on every system.
        folder: folder.replace('\\', "/"),
    };
    assert_eq!(why(), elsewhere);

    // A rebase that stopped there gives the branch back at its end; Git lists none until then.
    let there = repo.dir.join("다른 폴더");
    write_in(&there, NOTE, "theirs\n");
    git_in(&there, &["commit", "-qam", "theirs"]);
    repo.commit(&[(NOTE, "ours\n")]);
    assert!(!run_in(&there, &["rebase", "-q", "main"]).status.success());
    assert_eq!(why(), elsewhere);
}

#[test]
fn an_unfinished_act_and_files_left_in_conflict_stop_it() {
    let repo = Planted::new("switch-unfinished", &[(NOTE, "one\n")]);
    repo.branch_with(FEATURE, &[(NOTE, "theirs\n")]);
    repo.commit(&[(NOTE, "ours\n")]);
    let refused = |operation| {
        let unfinished = BranchRefusal::Unfinished { operation };
        assert_eq!(repo.no_way(new_here("새것"), ChangesGo::Bring), unfinished);
        let to = Goal::Branch(FEATURE.into());
        assert_eq!(repo.no_way(to, ChangesGo::Stash), unfinished);
        assert_eq!(repo.no_stash(), unfinished);
    };
    assert!(
        !run_in(&repo.work, &["merge", "-q", FEATURE])
            .status
            .success()
    );
    refused(UnfinishedAct::Merge);
    repo.git(&["merge", "--abort"]);
    assert!(
        !run_in(&repo.work, &["cherry-pick", FEATURE])
            .status
            .success()
    );
    refused(UnfinishedAct::CherryPick);
    repo.git(&["cherry-pick", "--abort"]);
    repo.git(&["bisect", "start"]);
    refused(UnfinishedAct::Bisect);
    repo.git(&["bisect", "reset"]);
    assert!(
        !run_in(&repo.work, &["rebase", "-q", FEATURE])
            .status
            .success()
    );
    refused(UnfinishedAct::Rebase);
    repo.git(&["rebase", "--abort"]);

    assert!(
        !run_in(&repo.work, &["merge", "-q", "--squash", FEATURE])
            .status
            .success()
    );
    let why = repo.no_way(new_here("새것"), ChangesGo::Bring);
    assert_eq!(
        why,
        BranchRefusal::Unsettled {
            files: names(&[NOTE])
        }
    );
}

#[test]
fn a_file_whose_program_only_the_repository_names_stops_a_switch_and_starts_nothing() {
    let repo = Planted::new("switch-filter", &[(NOTE, "one\n")]);
    let ran = repo.dir.join("ran");
    let program = format!("touch '{}'; cat", ran.display());
    repo.branch_with(
        FEATURE,
        &[
            (".gitattributes", "*.비밀 filter=seal\n"),
            ("a.비밀", "x\n"),
        ],
    );
    test_git_settings::set(
        &repo.work,
        &[
            ("filter.seal.clean", &program),
            ("filter.seal.smudge", &program),
        ],
    );
    let why = repo.no_way(Goal::Branch(FEATURE.into()), ChangesGo::Bring);
    assert_eq!(
        why,
        BranchRefusal::Filtered {
            files: names(&["a.비밀"])
        }
    );
    // No file moves for a branch made here.
    assert_eq!(
        repo.go(new_here("새것"), ChangesGo::Bring),
        switched("새것")
    );

    repo.write(".gitattributes", "*.비밀 filter=seal\n");
    repo.write("b.비밀", "mine\n");
    assert_eq!(
        repo.no_stash(),
        BranchRefusal::Filtered {
            files: names(&["b.비밀"])
        }
    );
    assert!(!ran.exists());
}

#[test]
fn a_hook_and_the_other_settings_of_a_repository_start_nothing() {
    let repo = Planted::new("switch-hook", &[(NOTE, "one\n")]);
    repo.branch_with(FEATURE, &[(NOTE, "theirs\n")]);
    let ran = repo.dir.join("ran");
    let program = format!("touch '{}'", ran.display());
    let hook = repo.work.join(".git/hooks/post-checkout");
    fs::create_dir_all(hook.parent().unwrap()).unwrap();
    fs::write(&hook, format!("#!/bin/sh\n{program}\n")).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        // Git passes over one that may not run.
        assert!(!has_checkout_hook(&repo.work));
        fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
    }
    test_git_settings::set(&repo.work, &[("core.fsmonitor", &program)]);
    assert_eq!(
        repo.switch(FEATURE, ChangesGo::Bring),
        Became::Done(BranchSwitched::Switched {
            branch: FEATURE.into(),
            stash: None,
            is_hook_left_out: true,
            left_commit: None,
            not_written: Some(Vec::new()),
        })
    );
    assert!(!ran.exists());
    test_git_settings::set(&repo.work, &[("core.hooksPath", "nowhere")]);
    assert!(!has_checkout_hook(&repo.work));
}

#[test]
fn the_edits_in_a_submodule_stay() {
    let repo = Planted::new("switch-submodule", &[(NOTE, "one\n")]);
    let source = repo.dir.join("부품 원본");
    test_git_settings::repository(&source, &test_git_settings::TESTER);
    write_in(&source, "a.md", "a\n");
    git_in(&source, &["add", "a.md"]);
    git_in(&source, &["commit", "-qm", "a"]);
    let add = [
        "-c",
        "protocol.file.allow=always",
        "submodule",
        "--quiet",
        "add",
    ];
    repo.git(&[&add[..], &[source.to_str().unwrap(), "부품"]].concat());
    repo.commit(&[]);
    let commit = git_in(&source, &["rev-parse", "HEAD"]);
    repo.git(&["switch", "-q", "-c", FEATURE]);
    git_in(&source, &["commit", "-q", "--allow-empty", "-m", "b"]);
    git_in(&repo.work.join("부품"), &["fetch", "-q"]);
    let next = git_in(&source, &["rev-parse", "HEAD"]);
    assert_ne!(commit, next);
    repo.git(&[
        "update-index",
        "--cacheinfo",
        &format!("160000,{next},부품"),
    ]);
    repo.git(&["commit", "-qm", "next"]);
    repo.git(&["switch", "-q", "main"]);
    test_git_settings::set(&repo.work, &[("submodule.recurse", "true")]);
    repo.write("부품/a.md", "mine\n");
    assert_eq!(repo.switch(FEATURE, ChangesGo::Stash), switched(FEATURE));
    assert_eq!(repo.text("부품/a.md"), "mine\n");
}
