use std::fs;

use super::super::GitRestoreResult;
use super::*;
use crate::held_text::{BACK, GitPutBackAnswer, MOST_HELD};
use crate::repository_files::test_support::Planted;
use crate::test_support::presses::{git_held_texts, git_put_back, git_restore_file};
use crate::trash::stand_in::{StandIn, install};
use git_calls::test_git::a_turn;
use shown_changes::changes::file_time;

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
        turn: &a_turn(),
        repo_root: &planted.work,
        path: FILE,
        source: "HEAD",
        seen,
        staged: Staged::Nothing,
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
            assert_eq!(put_back(&planted, held), BACK);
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
    assert_eq!(put_back(&planted, held), BACK);
    assert_eq!(bytes(&planted), MINE.as_bytes());
}

#[test]
fn a_deleted_document_that_was_restored_can_be_deleted_again() {
    let (planted, _) = two_versions("restore-deleted");
    planted.remove(FILE);
    let held = number(restore(&planted, "HEAD", RestoreOver::Deleted)).expect("it is held");
    assert_eq!(bytes(&planted), b"second\n");
    assert_eq!(put_back(&planted, held), BACK);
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

/// Git answers every question about the version and then cannot print it.
#[cfg(unix)]
#[test]
fn a_restore_that_git_refuses_leaves_the_text_and_holds_nothing() {
    let scratch = shown_changes::test_support::Scratch::new("restore-refused");
    scratch.commit(FILE, "first\n");
    let file = scratch.work.join(FILE);
    fs::write(&file, MINE).unwrap();
    let _git = scratch.with_git("case \"$*\" in *'cat-file --filters'*) exit 128;; esac");
    let over = RestoreOver::ReadAt(file_time(&file).unwrap());
    let refused = git_restore_file(scratch.vault(), FILE.into(), "HEAD".into(), over).unwrap_err();
    assert!(refused.starts_with("git-restore-failed"), "{refused}");
    assert_eq!(fs::read(&file).unwrap(), MINE.as_bytes());
    let held = git_held_texts(scratch.vault()).unwrap().unwrap();
    assert!(held.is_empty());
}

/// Words that Git fills in, and line ends it would now write otherwise, are what it wrote.
#[test]
fn a_text_comes_back_over_a_version_that_git_does_not_write_as_it_stores_it() {
    for (rule, old) in [
        ("*.md ident\n", "first $Id$\n"),
        ("*.md text eol=crlf\n", "first\r\nold\n"),
    ] {
        let planted = Planted::new("restore-as-written", &[(FILE, old)]);
        let first = planted.git(&["rev-parse", "HEAD"]);
        planted.write(".gitattributes", rule);
        planted.write(FILE, "second\n");
        planted.commit_all("second");
        planted.write(FILE, MINE);
        let held = number(over_shown(&planted, &first)).expect("the text is held");
        assert_eq!(put_back(&planted, held), BACK, "{rule}");
        assert_eq!(bytes(&planted), MINE.as_bytes());
    }
}

#[test]
fn a_document_staged_as_new_stays_named_to_git_and_put_back_says_it_is_unstaged() {
    let (planted, first) = two_versions("restore-staged-new");
    planted.git(&["rm", "-q", FILE]);
    planted.commit_all("gone");
    planted.write(FILE, MINE);
    planted.git(&["add", FILE]);
    let answer = over_shown(&planted, &first).unwrap();
    let GitRestoreResult::Done {
        still_staged: false,
        put_back: Some(held),
        ..
    } = answer
    else {
        panic!("{answer:?}");
    };
    assert_eq!(planted.git(&["status", "--porcelain"]), format!("A {FILE}"));
    let back = GitPutBackAnswer::Back { unstaged: true };
    assert_eq!(put_back(&planted, held), back);
    assert_eq!(bytes(&planted), MINE.as_bytes());
    assert_eq!(planted.git(&["ls-files", FILE]), FILE);
}

fn on_another_disk_from_git(planted: &Planted, over: RestoreOver, seen: Left) -> Replaced {
    let replacing = Replacing {
        turn: &a_turn(),
        repo_root: &planted.work,
        path: FILE,
        source: "HEAD",
        seen,
        staged: Staged::Nothing,
        over,
        is_withheld: false,
    };
    let trash = StandIn::Folder(beside(planted));
    replacing.replace(Taken::InPlace, &trash).unwrap()
}

#[test]
fn where_no_file_can_go_aside_the_person_is_asked_and_the_text_goes_to_the_trash() {
    let (planted, _) = two_versions("restore-other-disk");
    planted.write(FILE, MINE);
    let seen = || Left::read(&planted.work, FILE);
    let shown = RestoreOver::ReadAt(read_at(&planted));
    let asked = on_another_disk_from_git(&planted, shown, seen());
    assert_eq!(asked, Replaced::NoRoom(Unheld::Trash));
    assert_eq!(bytes(&planted), MINE.as_bytes());
    let agreed = RestoreOver::Unheld {
        read_at: read_at(&planted),
        goes: Unheld::Trash,
    };
    let done = on_another_disk_from_git(&planted, agreed, seen());
    assert!(matches!(
        done,
        Replaced::Done(Done {
            put_back: None,
            is_trashed: true,
            ..
        })
    ));
    assert_eq!(bytes(&planted), b"second\n");
    let kept = fs::read(beside(&planted).join(FILE)).unwrap();
    assert_eq!(kept, MINE.as_bytes());
    planted.remove(FILE);
    let done = on_another_disk_from_git(&planted, RestoreOver::Deleted, Left::Nothing);
    assert!(matches!(
        done,
        Replaced::Done(Done {
            put_back: None,
            is_trashed: false,
            ..
        })
    ));
    assert_eq!(bytes(&planted), b"second\n");
}

/// Another program makes a file of the name while the document is aside.
#[test]
fn a_version_never_takes_the_place_of_a_file_that_appeared_meanwhile() {
    let (planted, _) = two_versions("restore-appeared");
    let version = Version::beside(&planted.work, "HEAD", FILE)
        .unwrap()
        .unwrap();
    planted.write(FILE, MINE);
    let refused = version.place(&planted.work.join(FILE), None).unwrap_err();
    assert_eq!(refused.kind(), ErrorKind::AlreadyExists);
    assert_eq!(bytes(&planted), MINE.as_bytes());
    assert_eq!(fs::read_dir(&planted.work).unwrap().count(), 2);
}

/// Another Git takes the index once Atlas is about to take the text out of it.
#[cfg(unix)]
#[test]
fn an_index_that_another_git_holds_at_the_end_is_told() {
    let scratch = shown_changes::test_support::Scratch::new("restore-still-staged");
    scratch.commit(FILE, "first\n");
    let first = scratch.git(&["rev-parse", "HEAD"]);
    scratch.commit(FILE, "second\n");
    fs::write(scratch.work.join(FILE), MINE).unwrap();
    scratch.git(&["add", FILE]);
    let lock = scratch.work.join(".git/index.lock");
    let _git = scratch.with_git(&format!(
        "case \"$*\" in *--source=HEAD*) : > '{}';; esac",
        lock.display()
    ));
    let over = RestoreOver::ReadAt(file_time(&scratch.work.join(FILE)).unwrap());
    let answer = git_restore_file(scratch.vault(), FILE.into(), first, over).unwrap();
    let GitRestoreResult::Done {
        still_staged: true,
        put_back: Some(held),
        ..
    } = answer
    else {
        panic!("{answer:?}");
    };
    assert_eq!(git_put_back(scratch.vault(), held), Ok(Some(BACK)));
}

#[test]
fn a_version_whose_filter_does_not_run_here_is_never_written_as_it_is_stored() {
    let planted = Planted::new("restore-filter", &[(FILE, "stored\n")]);
    planted.write(".gitattributes", "*.md filter=shift\n");
    planted.git(&["config", "filter.shift.smudge", "tr b-za a-z"]);
    let refused = Version::beside(&planted.work, "HEAD", FILE).err().unwrap();
    assert!(refused.starts_with("git-repository-filter"), "{refused}");
}

#[test]
fn a_restore_that_cannot_place_the_version_leaves_what_was_staged() {
    let (planted, first) = two_versions("restore-refused-staged");
    planted.write(FILE, MINE);
    planted.git(&["add", FILE]);
    let staged = planted.git(&["ls-files", "--stage"]);
    let replacing = Replacing {
        turn: &a_turn(),
        repo_root: &planted.work,
        path: FILE,
        source: &first,
        seen: Left::Nothing,
        staged: Staged::Changed,
        over: RestoreOver::Deleted,
        is_withheld: false,
    };
    let refused = replacing.write(&Taken::Nothing).unwrap_err();
    assert_eq!(refused, "restore-place-taken");
    assert_eq!(planted.git(&["ls-files", "--stage"]), staged);
    assert_eq!(bytes(&planted), MINE.as_bytes());
}
