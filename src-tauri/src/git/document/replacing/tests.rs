use std::fs;

use super::super::{GitRestoreResult, git_restore_file};
use super::*;
use crate::app_shell::trash::stand_in::{StandIn, install};
use crate::git::changes::file_time;
use crate::git::held_text::{GitPutBackAnswer, MOST_HELD, git_held_texts, git_put_back};
use crate::git::repository_files::test_support::Planted;

const FILE: &str = "orders.md";
/// Korean text with Windows line ends, and a last line without one.
const MINE: &str = "주문\r\n커밋하지 않은 줄\r\n끝";

/// Two commits of the document; answers the first one's id.
fn two_versions(label: &str) -> (Planted, String) {
    let planted = Planted::new(label, &[(FILE, "first\n")]);
    let first = planted.git(&["rev-parse", "HEAD"]);
    planted.write(FILE, "second\n");
    planted.commit_all("second");
    install(StandIn::Folder(beside(&planted)));
    (planted, first)
}

fn beside(planted: &Planted) -> PathBuf {
    planted.work.with_file_name("trash")
}

fn bytes(planted: &Planted) -> Vec<u8> {
    fs::read(planted.work.join(FILE)).unwrap()
}

fn read_at(planted: &Planted) -> f64 {
    file_time(&planted.work.join(FILE)).unwrap()
}

fn restore(planted: &Planted, source: &str, over: RestoreOver) -> Result<GitRestoreResult, String> {
    git_restore_file(planted.vault(), FILE.into(), source.into(), over)
}

fn over_shown(planted: &Planted, source: &str) -> Result<GitRestoreResult, String> {
    restore(planted, source, RestoreOver::ReadAt(read_at(planted)))
}

fn number(answer: Result<GitRestoreResult, String>) -> Option<u32> {
    match answer.unwrap() {
        GitRestoreResult::Done { put_back, .. } => put_back,
        GitRestoreResult::NoRoom { goes } => panic!("no room: {goes:?}"),
    }
}

fn put_back(planted: &Planted, number: u32) -> GitPutBackAnswer {
    git_put_back(planted.vault(), number).unwrap().unwrap()
}

fn held_count(planted: &Planted) -> usize {
    git_held_texts(planted.vault()).unwrap().unwrap().len()
}

/// The step alone, over a file checked as `seen`.
fn step(planted: &Planted, seen: Left) -> Result<Replaced, String> {
    let replacing = Replacing {
        repo_root: &planted.work,
        path: FILE,
        source: "HEAD",
        seen,
        over: RestoreOver::Unchanged,
        is_withheld: false,
    };
    replacing.run(&StandIn::Refuses)
}

#[test]
fn an_uncommitted_text_comes_back_byte_for_byte_and_again_after_a_second_restore() {
    let (planted, first) = two_versions("restore-put-back");
    planted.write(FILE, MINE);
    for (source, text) in [(first.as_str(), "first\n"), ("HEAD", "second\n")] {
        for _ in 0..2 {
            let held = number(over_shown(&planted, source)).expect("the text is held");
            assert_eq!(bytes(&planted), text.as_bytes());
            assert_eq!(put_back(&planted, held), GitPutBackAnswer::Back);
            assert_eq!(bytes(&planted), MINE.as_bytes());
            assert_eq!(planted.git(&["diff", "--cached", "--name-only"]), "");
            assert_eq!(put_back(&planted, held), GitPutBackAnswer::Gone);
        }
    }
}

/// The old version has line ends that Git would no longer store, so its file never equals it.
#[test]
fn a_text_comes_back_over_a_version_from_before_line_ends_were_set() {
    let planted = Planted::new("restore-line-ends", &[(FILE, "first\r\nold\r\n")]);
    let first = planted.git(&["rev-parse", "HEAD"]);
    planted.write(".gitattributes", "*.md text eol=lf\n");
    planted.write(FILE, "second\n");
    planted.commit_all("second");
    planted.write(FILE, MINE);
    let held = number(over_shown(&planted, &first)).expect("the text is held");
    assert_eq!(bytes(&planted), b"first\r\nold\r\n");
    assert_eq!(put_back(&planted, held), GitPutBackAnswer::Back);
    assert_eq!(bytes(&planted), MINE.as_bytes());
}

#[test]
fn a_deleted_document_that_was_restored_can_be_deleted_again() {
    let (planted, _) = two_versions("restore-deleted");
    planted.remove(FILE);
    let held = number(restore(&planted, "HEAD", RestoreOver::Deleted)).expect("it is held");
    assert_eq!(bytes(&planted), b"second\n");
    assert_eq!(put_back(&planted, held), GitPutBackAnswer::Back);
    assert!(!planted.work.join(FILE).exists());
}

#[test]
fn a_document_that_has_the_text_already_offers_nothing_to_put_back() {
    let (planted, _) = two_versions("restore-nothing");
    let answer = restore(&planted, "HEAD", RestoreOver::Unchanged).unwrap();
    assert!(matches!(
        answer,
        GitRestoreResult::Done {
            restored: false,
            put_back: None,
            ..
        }
    ));
    assert_eq!(held_count(&planted), 0);
}

#[test]
fn a_text_without_room_goes_nowhere_before_the_person_agreed() {
    let (planted, first) = two_versions("restore-no-room");
    let large = "x".repeat(MOST_HELD + 1);
    for (trash, goes) in [
        (StandIn::Folder(beside(&planted)), Unheld::Trash),
        (StandIn::Missing, Unheld::Lost),
    ] {
        install(trash);
        planted.write(FILE, &large);
        let answer = over_shown(&planted, &first).unwrap();
        assert!(matches!(answer, GitRestoreResult::NoRoom { goes: told } if told == goes));
        assert!(bytes(&planted) == large.as_bytes());
        assert!(!beside(&planted).join(FILE).exists());
        let agreed = RestoreOver::Unheld {
            read_at: read_at(&planted),
            goes,
        };
        let answer = restore(&planted, &first, agreed).unwrap();
        let expected = goes == Unheld::Trash;
        assert!(matches!(
            answer,
            GitRestoreResult::Done { put_back: None, trashed, .. } if trashed == expected
        ));
        assert_eq!(bytes(&planted), b"first\n");
        if expected {
            let kept = fs::read(beside(&planted).join(FILE)).unwrap();
            assert!(kept == large.as_bytes());
            fs::remove_dir_all(beside(&planted)).unwrap();
        }
    }
    install(StandIn::Refuses);
    planted.write(FILE, &large);
    let agreed = RestoreOver::Unheld {
        read_at: read_at(&planted),
        goes: Unheld::Trash,
    };
    let refused = restore(&planted, &first, agreed).unwrap_err();
    assert!(refused.starts_with("restore-trash-refused"), "{refused}");
    assert!(bytes(&planted) == large.as_bytes());
}

#[test]
fn a_file_written_after_the_check_is_refused_and_stands() {
    let (planted, _) = two_versions("restore-raced");
    let seen = Left::read(&planted.work, FILE);
    planted.write(FILE, MINE);
    let refused = step(&planted, seen).unwrap_err();
    assert!(refused.starts_with("restore-changed-since"), "{refused}");
    assert_eq!(bytes(&planted), MINE.as_bytes());
    assert_eq!(held_count(&planted), 0);
}

/// Git, told to write there, would delete the folder first.
#[test]
fn a_restore_deletes_nothing_that_stands_in_its_place() {
    let (planted, _) = two_versions("restore-taken");
    planted.remove(FILE);
    planted.write(&format!("{FILE}/note.txt"), "kept\n");
    let refused = step(&planted, Left::Nothing).unwrap_err();
    assert!(refused.starts_with("restore-place-taken"), "{refused}");
    let kept = planted.work.join(FILE).join("note.txt");
    assert_eq!(fs::read(kept).unwrap(), b"kept\n");
}

#[test]
fn a_restore_that_git_refuses_leaves_the_text_and_holds_nothing() {
    let (planted, first) = two_versions("restore-refused");
    planted.write(FILE, MINE);
    planted.write(".git/index.lock", "");
    let refused = over_shown(&planted, &first).unwrap_err();
    assert!(refused.starts_with("git-restore-failed"), "{refused}");
    assert_eq!(bytes(&planted), MINE.as_bytes());
    assert_eq!(held_count(&planted), 0);
}
