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

/// Git's own merge puts every tracked file back where a strategy fails, and shows no such edit.
#[test]
fn an_edit_git_was_told_not_to_show_stops_a_merge_of_two_sides() {
    let repo = two_sides("merge-hidden");
    repo.git(&["update-index", "--assume-unchanged", "b.md"]);
    repo.write("b.md", "hidden\n");
    let hidden = BranchRefusal::NotStashable {
        files: names(&["b.md"]),
        because: NotStashable::HiddenEdit,
    };
    assert_eq!(why_not(&repo, AtConflict::Refuse), hidden);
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
