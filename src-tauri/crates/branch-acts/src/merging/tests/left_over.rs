//! Files that Git leaves behind or could not write, which are told from the person's, and files of the
//! person's that have the very text a merge writes.

use std::os::unix::fs::PermissionsExt;

use super::*;

/// The other side has `c.md`, and a new file in the folder; `has_own` as in a merge of two sides.
fn into_folder(label: &str, has_own: bool) -> Planted {
    let repo = Planted::new(label, &[("문서/a.md", "a\n"), ("문서/b.md", "b\n")]);
    repo.git(&["switch", "-q", "-c", FEATURE]);
    repo.git(&["rm", "-q", "문서/b.md"]);
    repo.commit(&[
        ("문서/그쪽 것.md", "theirs\n"),
        ("문서/a.md", "theirs\n"),
        ("c.md", "c\n"),
    ]);
    repo.git(&["switch", "-q", "main"]);
    if has_own {
        repo.commit(&[("e.md", "e\n")]);
    }
    repo
}

fn close(repo: &Planted, mode: u32) {
    let folder = repo.work.join("문서");
    fs::set_permissions(folder, fs::Permissions::from_mode(mode)).unwrap();
}

fn left_by_merge(files: &[&str]) -> BranchRefusal {
    BranchRefusal::LeftByMerge {
        files: names(files),
    }
}

#[test]
fn what_a_merge_that_was_given_up_left_is_nobodys_work_to_the_next_one() {
    for has_own in [false, true] {
        let repo = into_folder("merge-left", has_own);
        close(&repo, 0o555);
        let went = merge(&repo, AtConflict::Refuse);
        close(&repo, 0o755);
        let Became::Done(BranchMerged::GivenUp { left, .. }) = &went else {
            panic!("{went:?}");
        };
        assert!(left.contains(&"c.md".to_string()), "{went:?}");
        repo.git(&["checkout", "-q", "--", "문서"]);
        for _ in 0..2 {
            let why = left_by_merge(&["c.md"]);
            assert_eq!(why_not(&repo, AtConflict::Refuse), why);
            assert_eq!(looked(&repo, &local(FEATURE)).against, Some(why));
        }
        // Written on, it is the person's.
        repo.write("c.md", "mine\n");
        let mine = BranchRefusal::InWay {
            changed: Vec::new(),
            new: names(&["c.md"]),
            ignored: Vec::new(),
        };
        assert_eq!(why_not(&repo, AtConflict::Refuse), mine);
        fs::remove_file(repo.work.join("c.md")).unwrap();
        let _ = undo_of(&repo, &merge(&repo, AtConflict::Refuse));
    }
}

#[test]
fn a_way_back_names_the_files_that_did_not_go_back() {
    for has_own in [false, true] {
        let repo = into_folder("undo-closed", has_own);
        let undo = undo_of(&repo, &merge(&repo, AtConflict::Refuse));
        close(&repo, 0o555);
        let went = undone(&undo);
        close(&repo, 0o755);
        let Became::Done(MergeUndone::Undone { not_written, .. }) = &went else {
            panic!("{went:?}");
        };
        let mut all = not_written.clone().unwrap();
        all.sort_unstable();
        assert_eq!(all, names(&["문서/a.md", "문서/b.md", "문서/그쪽 것.md"]));
        assert_eq!(repo.text("문서/a.md"), "theirs\n");
        let why = why_not(&repo, AtConflict::Refuse);
        assert_eq!(why, left_by_merge(&["문서/a.md", "문서/그쪽 것.md"]));
    }
}

/// The other side has `.env`, which is ignored here. Git would write over it.
#[test]
fn an_ignored_file_stands_against_a_merge_also_with_the_text_that_arrives() {
    for has_own in [false, true] {
        let repo = Planted::new("merge-ignored", &[(".gitignore", ".env\n")]);
        repo.branch_with(FEATURE, &[(".env", "SAME")]);
        if has_own {
            repo.commit(&[("e.md", "e\n")]);
        }
        for text in ["SAME", "MINE"] {
            repo.write(".env", text);
            let own = fs::Permissions::from_mode(0o600);
            fs::set_permissions(repo.work.join(".env"), own).unwrap();
            let before = fs::metadata(repo.work.join(".env")).unwrap();
            let why = BranchRefusal::InWay {
                changed: Vec::new(),
                new: Vec::new(),
                ignored: names(&[".env"]),
            };
            assert_eq!(why_not(&repo, AtConflict::Refuse), why);
            assert_eq!(looked(&repo, &local(FEATURE)).against, Some(why));
            let after = fs::metadata(repo.work.join(".env")).unwrap();
            assert_eq!(after.permissions(), before.permissions());
            assert_eq!(after.modified().unwrap(), before.modified().unwrap());
        }
    }
}

/// So a merge that goes back never meets one: `reset --merge` would take such a file for its own.
#[test]
fn an_edit_git_was_told_not_to_show_stands_against_a_merge_also_with_the_text_that_arrives() {
    for flag in ["--assume-unchanged", "--skip-worktree"] {
        for has_own in [false, true] {
            let repo = Planted::new("merge-hidden-same", &[("d.md", "d\n")]);
            repo.branch_with(FEATURE, &[("d.md", "SAME\n"), ("c.md", "c\n")]);
            if has_own {
                repo.commit(&[("e.md", "e\n")]);
            }
            repo.git(&["update-index", flag, "d.md"]);
            repo.write("d.md", "SAME\n");
            let why = BranchRefusal::InWay {
                changed: names(&["d.md"]),
                new: Vec::new(),
                ignored: Vec::new(),
            };
            assert_eq!(why_not(&repo, AtConflict::Refuse), why, "{flag}");
        }
    }
}
