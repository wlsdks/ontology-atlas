//! Files that Git leaves behind or could not write, which are told from the person's, and ignored files
//! that are already what a merge writes.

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
        // Nothing of it is left by now, so the same text is somebody's from here on.
        repo.write("c.md", "c\n");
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
    }
}

/// The other side has `.env`, which is ignored here.
fn with_ignored(label: &str, has_own: bool) -> Planted {
    let repo = Planted::new(label, &[(".gitignore", ".env\n"), ("문서/a.md", "a\n")]);
    repo.branch_with(
        FEATURE,
        &[(".env", "SAME"), ("문서/그쪽 것.md", "theirs\n")],
    );
    if has_own {
        repo.commit(&[("e.md", "e\n")]);
    }
    repo.write(".env", "SAME");
    repo
}

fn second_names_are_gone(repo: &Planted) -> bool {
    let mut all = fs::read_dir(repo.work.join(".git")).unwrap();
    !all.any(|it| {
        let name = it.unwrap().file_name();
        name.to_string_lossy().starts_with("atlas-second-names")
    })
}

#[test]
fn an_ignored_file_with_the_text_that_arrives_stops_no_merge() {
    for has_own in [false, true] {
        let repo = with_ignored("merge-same", has_own);
        assert_eq!(looked(&repo, &local(FEATURE)).against, None);
        let _ = undo_of(&repo, &merge(&repo, AtConflict::Refuse));
        assert_eq!(repo.text(".env"), "SAME");
        assert_eq!(repo.git(&["status", "--short"]), "");
        assert!(second_names_are_gone(&repo));

        // One that is given up leaves it where it was.
        let repo = with_ignored("merge-same-closed", has_own);
        close(&repo, 0o555);
        let went = merge(&repo, AtConflict::Refuse);
        close(&repo, 0o755);
        let is_given_up = matches!(went, Became::Done(BranchMerged::GivenUp { .. }));
        assert!(is_given_up, "{went:?}");
        assert_eq!(repo.text(".env"), "SAME");
    }
}

/// Saved over between the look and Git, in the way of an editor.
#[test]
fn a_newer_text_of_such_a_file_is_not_written_over() {
    for has_own in [false, true] {
        let repo = with_ignored("merge-same-newer", has_own);
        let asked = to_merge(&repo, local(FEATURE), AtConflict::Refuse);
        let plan = asked.look().unwrap().unwrap();
        repo.write(".env.new", "NEWER");
        fs::rename(repo.work.join(".env.new"), repo.work.join(".env")).unwrap();
        let went = asked.merge(&a_turn(), &plan, &|_| true);
        let _ = undo_of(&repo, &went);
        assert_eq!(repo.text(".env"), "NEWER", "{went:?}");
    }
}
