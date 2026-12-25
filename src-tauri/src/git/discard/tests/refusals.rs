//! What is not discarded, each with the file, the index and the Trash as they were.

use super::*;
use crate::git::PageIndexes;
use crate::git::repository_files::NoTick;

fn refused(why: Reason) -> GitDiscardAnswer {
    GitDiscardAnswer::Refused { why: Why(why) }
}

/// Both commands say `why`, and nothing changes.
fn stays(planted: &Planted, path: &str, why: Reason) {
    let before = planted.world();
    assert_eq!(
        planted.question(path),
        GitDiscardQuestion::Refused { why: Why(why) },
        "{path}"
    );
    let asked = planted.asked(path);
    let answer = git_discard(
        planted.vault(),
        asked.path,
        asked.old_path,
        asked.stamp,
        true,
        None,
    );
    assert_eq!(answer, Ok(Some(refused(why))), "{path}");
    assert_eq!(planted.world(), before, "{path}");
}

#[test]
fn a_file_with_two_texts_that_no_commit_has_stays() {
    let planted = repository(&[("a.txt", "one\n")]);
    planted.write("a.txt", "staged\n");
    planted.write("new.txt", "staged\n");
    planted.git(&["add", "a.txt", "new.txt"]);
    planted.write("a.txt", "on disk\n");
    planted.write("new.txt", "on disk\n");
    for path in ["a.txt", "new.txt"] {
        stays(&planted, path, Reason::Discard(Refusal::StagedApart));
    }
}

#[test]
fn nothing_is_discarded_while_git_is_stopped_but_in_a_bisect() {
    for act in [&["merge", "side"][..], &["rebase", "side"]] {
        let planted = Planted::unborn("discard-stopped");
        planted.write("b.txt", "one\n");
        planted.two_sides("a.txt");
        planted.tries(act);
        planted.write("b.txt", "mine\n");
        for path in ["a.txt", "b.txt"] {
            stays(&planted, path, Reason::Discard(Refusal::Operation));
        }
    }
    let planted = repository(&[("a.txt", "one\n")]);
    planted.git(&["bisect", "start"]);
    planted.write("a.txt", "mine\n");
    planted.discarded("a.txt");
}

#[test]
fn a_conflict_that_no_act_left_stays() {
    let planted = Planted::unborn("discard-conflict");
    planted.two_sides("a.txt");
    planted.tries(&["merge", "--squash", "side"]);
    stays(&planted, "a.txt", Reason::NoTick(NoTick::Conflict));
}

#[test]
fn another_repository_inside_this_one_stays() {
    let planted = repository(&[("a.txt", "one\n")]);
    planted.nested("lib/shared");
    planted.commit_all("a repository inside");
    let shared = planted.work.join("lib/shared");
    fs::write(shared.join("inner.txt"), "two\n").unwrap();
    planted.commit_in(&shared);
    planted.nested("tools/worktree");
    for path in ["lib/shared", "tools/worktree"] {
        let row = planted.offered_row(path);
        assert_eq!(row["canDiscard"], false, "{path}");
        stays(&planted, path, Reason::NoTick(NoTick::OwnRepository));
    }
}

/// A program that only this repository names does not run here, so its file could not be written.
#[test]
fn a_file_whose_filter_is_refused_stays() {
    let planted = repository(&[("a.locked", "one\n"), ("old.locked", &numbered(9))]);
    planted.write(".gitattributes", "*.locked filter=lock\n");
    planted.commit_all("a filter");
    planted.write("a.locked", "two\n");
    planted.git(&["mv", "old.locked", "moved.txt"]);
    planted.write("new.locked", "new\n");
    planted.git(&["config", "filter.lock.clean", "tr a-z A-Z"]);
    planted.git(&["config", "filter.lock.smudge", "tr A-Z a-z"]);
    for path in ["a.locked", "new.locked", "moved.txt"] {
        stays(&planted, path, Reason::NoTick(NoTick::Filter));
    }
}

/// A rename whose new name has no filter, and one with a filter only for writing.
#[test]
fn a_filter_that_only_writes_the_old_file_keeps_it_too() {
    let planted = repository(&[("a.locked", "one\n")]);
    planted.write(".gitattributes", "*.locked filter=lock\n");
    planted.commit_all("a filter");
    planted.write("a.locked", "two\n");
    planted.git(&["config", "filter.lock.smudge", "tr A-Z a-z"]);
    stays(&planted, "a.locked", Reason::NoTick(NoTick::Filter));
}

/// Git was told not to look at it.
#[test]
fn an_edit_that_git_does_not_report_stays() {
    let planted = repository(&[("a.txt", "one\n")]);
    planted.git(&["update-index", "--assume-unchanged", "a.txt"]);
    planted.write("a.txt", "two\n");
    stays(&planted, "a.txt", Reason::NoTick(NoTick::LineEnds));
}

/// Git, asked to write the file, would delete what stands at its place.
#[test]
fn a_file_whose_place_something_else_took_stays() {
    let planted = repository(&[
        ("a", "one\n"),
        ("b/c.txt", "one\n"),
        ("old.txt", "x\ny\nz\n"),
    ]);
    planted.remove("a");
    planted.write("a/precious.txt", "kept\n");
    fs::remove_dir_all(planted.work.join("b")).unwrap();
    planted.write("b", "kept\n");
    planted.git(&["mv", "old.txt", "moved.txt"]);
    planted.write("old.txt/precious.txt", "kept\n");
    for path in ["a", "b/c.txt", "moved.txt"] {
        stays(&planted, path, Reason::Discard(Refusal::NameTaken));
    }
}

/// Git does not list what it ignores, and would delete it all the same.
#[test]
fn a_file_whose_place_an_ignored_file_took_stays() {
    let planted = repository(&[(".gitignore", "*.log\n"), ("a", "one\n")]);
    planted.remove("a");
    planted.write("a/precious.log", "kept\n");
    stays(&planted, "a", Reason::Discard(Refusal::NameTaken));
}

/// A commit's file under a folder that is now a new, staged file: unstaging the one would name both.
#[test]
fn a_staged_new_file_that_took_a_folders_name_stays() {
    let planted = repository(&[("b/c.txt", "one\n")]);
    planted.git(&["rm", "-q", "b/c.txt"]);
    planted.write("b", "mine\n");
    planted.git(&["add", "b"]);
    stays(&planted, "b", Reason::Discard(Refusal::NameTaken));
}

#[cfg(unix)]
#[test]
fn a_file_whose_folder_became_a_link_stays() {
    let planted = repository(&[("b/c.txt", "one\n")]);
    fs::rename(planted.work.join("b"), planted.beside("elsewhere")).unwrap();
    std::os::unix::fs::symlink(planted.beside("elsewhere"), planted.work.join("b")).unwrap();
    let before = planted.world();
    let question = planted.question("b/c.txt");
    assert!(
        !matches!(question, GitDiscardQuestion::Asks { .. }),
        "{question:?}"
    );
    assert_eq!(planted.world(), before);
}

#[cfg(target_os = "macos")]
#[test]
fn a_new_name_in_other_letters_stays() {
    let planted = repository(&[("Note.txt", "one\n")]);
    planted.git(&["mv", "Note.txt", "note.txt"]);
    let row = planted.offered_row("note.txt");
    assert_eq!(row["canDiscard"], false);
    stays(&planted, "note.txt", Reason::NoTick(NoTick::LetterCase));
}

/// The row offers the press for exactly what is not refused, but where only the asking looks.
#[test]
fn the_row_offers_discard_where_the_question_is_asked() {
    let planted = repository(&[
        (".gitattributes", "*.locked filter=lock\n* text=auto\n"),
        ("changed.txt", "one\n"),
        ("deleted.txt", "one\n"),
        ("old.txt", &numbered(9)),
        ("ends.txt", "one\ntwo\n"),
        ("a.locked", "one\n"),
        ("untracked.txt", "one\n"),
    ]);
    planted.nested("inner");
    planted.write("changed.txt", "two\n");
    planted.remove("deleted.txt");
    planted.git(&["mv", "old.txt", "moved.txt"]);
    planted.git(&["rm", "-q", "--cached", "untracked.txt"]);
    planted.write("ends.txt", "one\r\ntwo\r\n");
    planted.write("a.locked", "two\n");
    planted.write("new.txt", "new\n");
    planted.git(&["config", "filter.lock.clean", "tr a-z A-Z"]);
    let changes = json!(repository_changes(&planted.vault(), &PageIndexes::default()).unwrap());
    let rows = changes["rows"].as_array().unwrap();
    assert!(rows.len() > 7, "{rows:?}");
    let mut offered = 0;
    for row in rows {
        let path = row["path"].as_str().unwrap();
        let is_asked = matches!(planted.question(path), GitDiscardQuestion::Asks { .. });
        assert_eq!(row["canDiscard"], is_asked, "{path}");
        offered += usize::from(is_asked);
    }
    assert!(offered >= 5 && offered < rows.len());
}
