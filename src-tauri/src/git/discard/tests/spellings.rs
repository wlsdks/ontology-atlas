//! A file that Git and the disk spell otherwise. No press takes it for a new one.

use super::*;
use crate::git::discard::case::is_held_under_another_name;
use crate::git::repository_files::test_support::{APART, WHOLE};
use crate::git::repository_files::{Listing, NoTick};

fn respelled(known: &str, on_disk: &str, text: &str) -> Planted {
    let planted = Planted::respelled("discard-spelled", known, on_disk, text);
    install(StandIn::Folder(planted.beside("trash")));
    planted
}

impl Planted {
    /// The stamp that a row of a new file with this text has, whatever its name.
    fn stamp_of_a_new_file(&self, text: &str) -> String {
        self.write("beside.txt", text);
        let stamp = self.asked("beside.txt").stamp;
        self.remove("beside.txt");
        stamp
    }

    /// Neither the question nor the press for a row of `path` with `stamp` goes on, and every byte
    /// stays at its place.
    #[track_caller]
    fn keeps(&self, path: &str, old_path: Option<&str>, stamp: &str) {
        let before = self.world();
        let old_path = old_path.map(str::to_string);
        let (vault, path) = (self.vault(), path.to_string());
        let question = git_discard_ask(vault, path.clone(), old_path.clone(), stamp.into());
        let question = question.unwrap().unwrap();
        assert!(
            !matches!(question, GitDiscardQuestion::Asks { .. }),
            "{path}: {question:?}"
        );
        for held in [false, true] {
            let (path, old_path) = (path.clone(), old_path.clone());
            let answer = git_discard(self.vault(), path, old_path, stamp.into(), held, None);
            assert!(
                matches!(
                    answer,
                    Ok(Some(
                        GitDiscardAnswer::Changed | GitDiscardAnswer::Refused { .. }
                    ))
                ),
                "{answer:?}"
            );
        }
        assert_eq!(self.world(), before);
        assert!(!self.beside("trash").exists());
    }
}

/// The page still shows the row that such a file had, of a new file: changed or not, all of it is
/// what the row says.
#[test]
fn the_row_of_a_new_file_that_git_holds_under_another_name_takes_nothing_away() {
    for (known, on_disk) in [
        (APART.to_string(), WHOLE.to_string()),
        (WHOLE.to_string(), APART.to_string()),
        (format!("{APART}/a.txt"), format!("{WHOLE}/a.txt")),
        ("Note.txt".to_string(), "note.txt".to_string()),
        ("STRASSE".to_string(), "stra\u{df}e".to_string()),
        // One name to an older Mac's disk alone, which the list does not know of.
        ("\u{10a0}".to_string(), "\u{10d0}".to_string()),
    ] {
        for text in ["one\n", "two\n"] {
            let planted = respelled(&known, &on_disk, text);
            if !planted.finds_by(&known) {
                continue; // The disk tells the two names apart, and the file is new.
            }
            let stamp = planted.stamp_of_a_new_file(text);
            planted.keeps(&on_disk, None, &stamp);
            assert_eq!(planted.text(&known), text);
        }
    }
}

/// Git on a Mac prints whole syllables for the letters that stand apart on disk and in its index.
#[cfg(target_os = "macos")]
#[test]
fn the_row_of_a_name_that_git_alone_composes_takes_nothing_away() {
    for text in ["one\n", "two\n"] {
        let planted = respelled(APART, APART, text);
        planted.set("core.precomposeUnicode", Some(true));
        let stamp = planted.stamp_of_a_new_file(text);
        planted.keeps(WHOLE, None, &stamp);
        assert_eq!(planted.text(APART), text);
    }
}

/// Asked without the list, which finds such a name first on a disk whose rules it knows.
#[test]
fn what_the_list_misses_is_asked_of_the_disk_again() {
    for (known, on_disk) in [(APART, WHOLE), ("Note.txt", "note.txt")] {
        let planted = respelled(known, on_disk, "one\n");
        let is_one = planted.finds_by(known);
        planted.write("new.txt", "mine\n");
        let is_held = |path: &str| {
            let listing = Listing::read(&planted.work).unwrap();
            is_held_under_another_name(&planted.work, &listing, path).unwrap()
        };
        assert_eq!(is_held(on_disk), is_one, "{known:?} is in the index");
        assert!(!is_held("new.txt"));
        planted.git(&["rm", "-q", "--cached", known]);
        assert_eq!(is_held(on_disk), is_one, "{known:?} is in the last commit");
    }
}

/// As `git add --all` in a terminal leaves it, where Git is told that the disk tells names apart.
#[test]
fn a_file_that_git_holds_under_two_names_stays() {
    for (known, second) in [(APART, WHOLE), ("Note.txt", "note.txt")] {
        let planted = respelled(known, second, "one\n");
        if !planted.finds_by(known) {
            continue;
        }
        planted.hold(second, "one\n");
        let row = planted.offered_row(second);
        assert_eq!(row["canDiscard"], false);
        let stamp = row["stamp"].as_str().unwrap();
        planted.keeps(second, None, stamp);

        // The last commit alone has the first name, and the texts are too far apart for a rename.
        planted.git(&["rm", "-q", "--cached", known]);
        planted.write(second, numbered(20));
        planted.hold(second, &numbered(20));
        for name in [known, second] {
            let row = planted.offered_row(name);
            assert_eq!(row["canDiscard"], false);
            planted.keeps(name, None, row["stamp"].as_str().unwrap());
        }
    }
}

/// The second name takes the place of another file, so Git calls it that file's new name.
#[test]
fn a_rename_to_a_second_name_of_a_file_stays() {
    for (known, second) in [(APART, WHOLE), ("Note.txt", "note.txt")] {
        let planted = respelled(known, second, &numbered(20));
        if !planted.finds_by(known) {
            continue;
        }
        planted.write("gone.txt", numbered(20));
        planted.git(&["add", "gone.txt"]);
        planted.git(&["commit", "-qm", "another file"]);
        planted.git(&["rm", "-q", "gone.txt"]);
        planted.hold(second, &numbered(20));
        let row = planted.offered_row(second);
        assert_eq!(row["oldPath"], "gone.txt");
        assert_eq!(row["noTick"], json!(NoTick::LetterCase));
        planted.keeps(second, Some("gone.txt"), row["stamp"].as_str().unwrap());
    }
}

#[test]
fn an_edit_under_another_name_goes_back_and_comes_again() {
    for (known, on_disk, composes) in [
        (APART, WHOLE, true),
        (APART, APART, true),
        (WHOLE, APART, false),
        ("Note.txt", "note.txt", false),
    ] {
        let planted = respelled(known, on_disk, "two\n");
        if !planted.finds_by(known) {
            continue;
        }
        planted.set("core.precomposeUnicode", Some(composes));
        let question = planted.question(known);
        assert_eq!(question, asks(Goes::LastCommit, Some(1), true), "{known:?}");
        let number = planted.discarded(known);
        assert_eq!(planted.text(known), "one\n");
        assert_eq!(planted.put_back(number)["state"], "back");
        assert_eq!(planted.text(known), "two\n");
    }
}

/// Git on a Mac composes the letters of a name it is given, and finds no such name in its index.
#[test]
fn a_new_file_staged_with_its_letters_apart_leaves_the_index() {
    let planted = repository(&[("a.txt", "one\n")]);
    planted.set("core.precomposeUnicode", Some(false));
    planted.write(APART, "mine\n");
    planted.git(&["add", "--", APART]);
    planted.set("core.precomposeUnicode", Some(true));
    planted.press_discard(APART).unwrap();
    assert_eq!(planted.trashed(APART), "mine\n");
    assert_eq!(planted.git(&["ls-files"]), "a.txt");
}

#[test]
fn a_new_file_in_a_folder_that_git_spells_otherwise_goes_to_the_trash() {
    let known = format!("{APART}/a.txt");
    let planted = respelled(&known, &known, "one\n");
    planted.set("core.precomposeUnicode", Some(true));
    planted.write(&format!("{WHOLE}/new.txt"), "mine\n");
    planted.press_discard(&format!("{WHOLE}/new.txt")).unwrap();
    assert_eq!(planted.trashed("new.txt"), "mine\n");
    assert_eq!(planted.text(&known), "one\n");
}

/// On a disk that tells the two names apart the new one is a file of its own.
#[test]
fn a_new_file_whose_name_is_like_another_goes_to_the_trash_alone() {
    let planted = respelled("Note.txt", "Note.txt", "one\n");
    if planted.finds_by("note.txt") {
        return;
    }
    planted.write("note.txt", "mine\n");
    planted.press_discard("note.txt").unwrap();
    assert_eq!(planted.trashed("note.txt"), "mine\n");
    assert_eq!(planted.text("Note.txt"), "one\n");
}
