//! A file that Git and the disk spell otherwise. Whether two names are one file is the disk's to
//! say, so each test holds on a disk that takes them for one and on a disk that does not.

use super::*;
use crate::git::repository_files::test_support::{APART, WHOLE};

impl Planted {
    fn changed(&self) -> Vec<(String, How)> {
        let files = Listing::read(&self.work).unwrap().files.into_iter();
        files.map(|file| (file.path, file.how)).collect()
    }
}

/// What the list has when Git holds "one" as `known` and `text` stands as `on_disk`.
fn expected(is_one: bool, known: &str, on_disk: &str, text: Option<&str>) -> Vec<(String, How)> {
    let known = known.to_string();
    match text {
        Some("one\n") if is_one => Vec::new(),
        Some(_) if is_one => vec![(known, How::Modified)],
        Some(_) => vec![(known, How::Deleted), (on_disk.to_string(), How::Added)],
        None => vec![(known, How::Deleted)],
    }
}

/// `known` and `on_disk` under each value of `setting`: unchanged, edited and deleted.
fn is_one_row(label: &str, setting: &str, known: &str, on_disk: &str) {
    let planted = Planted::respelled(label, known, on_disk, "one\n");
    let is_one = planted.finds_by(known);
    for value in [Some(true), Some(false), None] {
        if setting == "core.ignoreCase" && value == Some(true) && !is_one {
            continue; // Git itself hides the new file then, being told that the names are one.
        }
        planted.set(setting, value);
        for text in [Some("one\n"), Some("two\n"), None] {
            match text {
                Some(text) => planted.write(on_disk, text),
                None => planted.remove(on_disk),
            }
            assert_eq!(
                planted.changed(),
                expected(is_one, known, on_disk, text),
                "{known:?} in Git, {on_disk:?} on disk, {setting} {value:?}, {text:?}"
            );
        }
    }
}

#[test]
fn a_file_is_one_row_whichever_way_its_letters_are_composed() {
    for known in [WHOLE, APART] {
        for on_disk in [WHOLE, APART] {
            is_one_row("spelled-file", "core.precomposeUnicode", known, on_disk);
        }
    }
}

#[test]
fn a_file_is_one_row_whichever_way_the_letters_of_its_folder_are_composed() {
    for known in [WHOLE, APART] {
        for on_disk in [WHOLE, APART] {
            let [known, on_disk] = [known, on_disk].map(|folder| format!("{folder}/a.txt"));
            is_one_row("spelled-folder", "core.precomposeUnicode", &known, &on_disk);
        }
    }
}

/// Git folds the letters of English alone, and a Mac's disk more of them.
#[test]
fn a_file_is_one_row_in_whichever_letter_case() {
    for (known, on_disk) in [("Note.txt", "note.txt"), ("stra\u{df}e", "STRASSE")] {
        for (known, on_disk) in [(known, on_disk), (on_disk, known)] {
            is_one_row("spelled-case", "core.ignoreCase", known, on_disk);
        }
    }
}

/// On a disk that tells the two names apart; two links to one text are two files as well.
#[test]
fn two_files_whose_names_are_alike_are_two_rows() {
    let planted = Planted::respelled("spelled-two", "Note.txt", "Note.txt", "two\n");
    if planted.finds_by("note.txt") {
        return;
    }
    let both = [("Note.txt", How::Modified), ("note.txt", How::Added)];
    let both = both.map(|(path, how)| (path.to_string(), how));
    planted.write("note.txt", "mine\n");
    assert_eq!(planted.changed(), both);
    planted.remove("note.txt");
    fs::hard_link(planted.work.join("Note.txt"), planted.work.join("note.txt")).unwrap();
    assert_eq!(planted.changed(), both);
}

#[test]
fn a_file_taken_out_of_git_and_kept_under_the_other_spelling_is_one_row() {
    for (known, on_disk) in [(APART, WHOLE), ("Note.txt", "note.txt")] {
        let planted = Planted::respelled("spelled-kept", known, on_disk, "two\n");
        let is_one = planted.finds_by(known);
        planted.git(&["rm", "-q", "--cached", known]);
        let expected = if is_one {
            reasons([(known, Some(NoTick::RemovedKept))])
        } else {
            reasons([(known, None), (on_disk, None)])
        };
        assert_eq!(planted.reasons(), expected);
    }
}

/// `git add --all` in a terminal gives a file the second name when it is told that the disk tells
/// the two apart. The name is staged and has its row, and a commit of it would hold the file twice.
#[test]
fn a_second_name_that_git_has_for_a_file_has_no_tick() {
    for (known, second) in [(APART, WHOLE), ("Note.txt", "note.txt")] {
        let planted = Planted::respelled("spelled-second", known, second, "one\n");
        let is_one = planted.finds_by(known);
        let same = is_one.then_some(NoTick::LetterCase);
        planted.hold(second, "one\n");
        if is_one {
            assert_eq!(planted.reasons(), reasons([(second, same)]));
        }
        // With another text the last commit's name is no old name of it.
        planted.git(&["rm", "-q", "--cached", known]);
        planted.write(second, numbered(20));
        planted.hold(second, &numbered(20));
        assert_eq!(planted.reasons(), reasons([(known, same), (second, same)]));
    }
}

#[test]
fn a_new_file_in_a_folder_that_git_spells_otherwise_is_new() {
    let (known, new) = (format!("{APART}/a.txt"), format!("{WHOLE}/new.txt"));
    let planted = Planted::respelled("spelled-new", &known, &known, "one\n");
    planted.write(&new, "mine\n");
    planted.set("core.precomposeUnicode", Some(true));
    assert_eq!(planted.changed(), [(new, How::Added)]);
}
