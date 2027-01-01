//! What stands against a merge is named, and nothing is changed.

use super::*;
use crate::refusal::UnfinishedAct;

#[test]
fn uncommitted_files_that_would_be_written_over_are_named_by_kind() {
    let repo = two_sides("merge-in-way");
    repo.git(&["switch", "-q", FEATURE]);
    repo.commit(&[(".env", "THEIRS")]);
    repo.git(&["switch", "-q", "main"]);
    repo.write(NOTE, "mine\n");
    repo.write("그쪽 것.md", "mine\n");
    repo.write(".env", "SECRET");
    let in_way = BranchRefusal::InWay {
        changed: names(&[NOTE]),
        new: names(&["그쪽 것.md"]),
        ignored: names(&[".env"]),
    };
    assert_eq!(why_not(&repo, AtConflict::StopThere), in_way);
    assert_eq!(looked(&repo, &local(FEATURE)).against, Some(in_way));
}

/// The same where the branch only moves on.
#[test]
fn a_move_forward_writes_over_no_ignored_file_either() {
    let repo = Planted::new("merge-ignored", &[(".gitignore", ".env\n")]);
    repo.branch_with(FEATURE, &[(".env", "THEIRS")]);
    repo.write(".env", "SECRET");
    let in_way = BranchRefusal::InWay {
        changed: Vec::new(),
        new: Vec::new(),
        ignored: names(&[".env"]),
    };
    assert_eq!(why_not(&repo, AtConflict::Refuse), in_way);
}

#[test]
fn a_deleted_file_that_the_merge_would_write_again_is_named() {
    for forwards in [true, false] {
        let repo = Planted::new("merge-deleted", &[("a.md", "a\n")]);
        repo.branch_with(FEATURE, &[("a.md", "theirs\n")]);
        if !forwards {
            repo.commit(&[("mine.md", "mine\n")]);
        }
        std::fs::remove_file(repo.work.join("a.md")).unwrap();
        let refused = BranchRefusal::InWay {
            changed: names(&["a.md"]),
            new: Vec::new(),
            ignored: Vec::new(),
        };
        assert_eq!(why_not(&repo, AtConflict::Refuse), refused);
        assert!(!repo.work.join("a.md").exists());
    }
}

/// It stops only a merge that would write that very file.
#[test]
fn an_edit_git_was_told_not_to_show_is_named_where_the_merge_writes() {
    let repo = two_sides("merge-hidden");
    repo.git(&["update-index", "--assume-unchanged", NOTE]);
    repo.write(NOTE, "hidden\n");
    let hidden = BranchRefusal::InWay {
        changed: names(&[NOTE]),
        new: Vec::new(),
        ignored: Vec::new(),
    };
    assert_eq!(why_not(&repo, AtConflict::Refuse), hidden);
}

/// A folder in a file's place, and a file the Finder locked, take no link of their own.
#[cfg(unix)]
#[test]
fn a_folder_and_a_locked_file_under_the_mark_stop_no_merge() {
    for kind in ["folder", "empty folder", "lock"] {
        let repo = two_sides("merge-mark");
        repo.commit(&[("d.md", "d\n")]);
        repo.git(&["update-index", "--assume-unchanged", "d.md"]);
        let place = repo.work.join("d.md");
        if kind == "lock" {
            repo.write("d.md", "hidden\n");
        } else {
            std::fs::remove_file(&place).unwrap();
            std::fs::create_dir(&place).unwrap();
        }
        if kind == "folder" {
            repo.write("d.md/key", "hidden\n");
        }
        let finder = |flag: &str| {
            if cfg!(target_os = "macos") && kind == "lock" {
                let mut run = std::process::Command::new("/usr/bin/chflags");
                assert!(run.arg(flag).arg(&place).status().unwrap().success());
            }
        };
        finder("uchg");
        let went = merge(&repo, AtConflict::Refuse);
        finder("nouchg");
        let merged = matches!(went, Became::Done(BranchMerged::Merged { .. }));
        assert!(merged, "{kind}: {went:?}");
        match kind {
            "folder" => assert_eq!(repo.text("d.md/key"), "hidden\n"),
            "lock" => assert_eq!(repo.text("d.md"), "hidden\n"),
            _ => assert!(place.is_dir()),
        }
    }
}

#[test]
fn a_side_that_moved_since_the_look_is_named() {
    let repo = two_sides("merge-moved");
    let asked = to_merge(&repo, local(FEATURE), AtConflict::Refuse);
    repo.git(&["branch", "-f", FEATURE, "HEAD~1"]);
    let commit = repo.git(&["rev-parse", "HEAD~1"]);
    let refused = |why| Became::Done(BranchMerged::Refused { why });
    let branch = FEATURE.to_string();
    let other = BranchRefusal::OtherMoved { branch, commit };
    assert_eq!(pressed(&asked), refused(other));

    let asked = to_merge(&repo, local(FEATURE), AtConflict::Refuse);
    repo.commit(&[]);
    let now = repo.here();
    assert_eq!(pressed(&asked), refused(BranchRefusal::Moved { now }));

    let mut asked = to_merge(&repo, local(FEATURE), AtConflict::Refuse);
    asked.from = local("없는-가지");
    let branch = "없는-가지".to_string();
    assert_eq!(
        pressed(&asked),
        refused(BranchRefusal::BranchGone { branch })
    );
}

#[test]
fn a_merge_that_is_on_no_branch_or_beside_an_unfinished_one_waits() {
    let repo = two_sides("merge-nowhere");
    repo.git(&["checkout", "-q", "--detach"]);
    assert_eq!(
        why_not(&repo, AtConflict::Refuse),
        BranchRefusal::OnNoBranch
    );

    let repo = clash("merge-twice");
    let _ = run_in(&repo.work, &["merge", "-q", FEATURE]);
    let operation = UnfinishedAct::Merge;
    let unfinished = BranchRefusal::Unfinished { operation };
    assert_eq!(why_not(&repo, AtConflict::StopThere), unfinished);
}

#[test]
fn what_the_settings_do_not_allow_is_said_before_the_press() {
    let not_foreseen = |setting: &str| BranchRefusal::NotForeseen {
        because: NotForeseen::Setting {
            setting: setting.into(),
        },
    };
    let options = "branch.main.mergeOptions";
    let squash = not_foreseen("--squash");
    let octopus = not_foreseen("pull.twohead = octopus");
    for (setting, value, why) in [
        ("merge.ff", "only", BranchRefusal::OnlyForward),
        (options, "--squash", squash),
        ("pull.twohead", "octopus", octopus),
    ] {
        let repo = two_sides("merge-settings");
        repo.git(&["config", setting, value]);
        assert_eq!(why_not(&repo, AtConflict::Refuse), why, "{setting}");
    }

    let repo = two_sides("merge-nobody");
    test_git_settings::forget_addresses(&repo.work);
    repo.git(&["config", "--unset-all", "user.name"]);
    assert_eq!(
        why_not(&repo, AtConflict::Refuse),
        BranchRefusal::NoIdentity
    );

    let repo = two_sides("merge-strangers");
    let tree = repo.git(&["write-tree"]);
    let lone = repo.git(&["commit-tree", "-m", "lone", &tree]);
    repo.git(&["branch", "-f", FEATURE, &lone]);
    assert_eq!(why_not(&repo, AtConflict::Refuse), BranchRefusal::Unrelated);
}

/// Atlas starts no program that only the repository names.
#[test]
fn files_the_repositorys_own_program_merges_are_named() {
    let repo = clash("merge-driver");
    let marker = repo.dir.join("ran");
    let program = format!("touch '{}'", marker.display());
    repo.git(&["config", "merge.own.driver", &program]);
    repo.commit(&[(".gitattributes", "b.md merge=own\n")]);
    let files = names(&["b.md"]);
    let own = BranchRefusal::OwnMerge { files };
    assert_eq!(why_not(&repo, AtConflict::StopThere), own);
    assert_eq!(looked(&repo, &local(FEATURE)).against, Some(own));
    assert!(!marker.exists());
}

/// Git makes no merge commit beside anything staged.
#[test]
fn what_is_staged_stands_against_a_merge_of_two_sides() {
    let repo = two_sides("merge-staged");
    repo.write("더한 것.md", "staged\n");
    repo.git(&["add", "더한 것.md"]);
    let in_way = BranchRefusal::InWay {
        changed: names(&["더한 것.md"]),
        new: Vec::new(),
        ignored: Vec::new(),
    };
    assert_eq!(why_not(&repo, AtConflict::Refuse), in_way);
}

/// Git itself merges beside each of these.
#[test]
fn a_merge_waits_for_each_act_that_is_unfinished() {
    for (file, text) in [
        ("REVERT_HEAD", "HEAD"),
        ("BISECT_LOG", "git bisect start\n"),
        ("rebase-apply/applying", ""),
        ("sequencer/todo", "revert HEAD a\nrevert HEAD b\n"),
    ] {
        let repo = two_sides("merge-beside-act");
        let path = repo.work.join(".git").join(file);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text.replace("HEAD", &repo.head())).unwrap();
        let why = why_not(&repo, AtConflict::Refuse);
        assert!(
            matches!(why, BranchRefusal::Unfinished { .. }),
            "{file}: {why:?}"
        );
    }
}

/// Git notes in `ORIG_HEAD` where the branch stood, and so over the branch that stands for.
#[test]
fn a_note_that_would_go_over_another_branch_is_named_with_it() {
    for forwards in [true, false] {
        let repo = Planted::new("merge-noted-over", &[("a.md", "a\n")]);
        repo.branch_with(FEATURE, &[("a.md", "theirs\n")]);
        repo.branch_with("mine", &[("mine.md", "never sent\n")]);
        if !forwards {
            repo.commit(&[("b.md", "b\n")]);
        }
        repo.git(&["symbolic-ref", "ORIG_HEAD", "refs/heads/mine"]);
        let over = BranchRefusal::NotedOver {
            file: ".git/ORIG_HEAD".into(),
            branch: "mine".into(),
        };
        let mine = repo.git(&["rev-parse", "mine"]);
        assert_eq!(looked(&repo, &local(FEATURE)).against, Some(over.clone()));
        assert_eq!(why_not(&repo, AtConflict::Refuse), over);
        assert_eq!(repo.git(&["rev-parse", "mine"]), mine);
        // As the page says to.
        std::fs::remove_file(repo.work.join(".git/ORIG_HEAD")).unwrap();
        let went = merge(&repo, AtConflict::Refuse);
        assert!(matches!(went, Became::Done(BranchMerged::Merged { .. })));
        assert_eq!(repo.git(&["rev-parse", "mine"]), mine);
    }
}
