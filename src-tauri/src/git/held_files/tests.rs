use super::*;
use crate::git::repository_files::test_support::{APART, WHOLE};
use crate::test_folder::TestFolder;

/// The names of one pair that this disk takes for one, or does not, and what tells Atlas so.
fn is_told_by_the_disk(name: &str, other: &str) {
    let folder = TestFolder::plain("another-name");
    fs::create_dir(folder.join(".git")).unwrap(); // It tells whether letter case counts here.
    fs::write(folder.join(name), "one\n").unwrap();
    let finds_it = fs::symlink_metadata(folder.join(other)).is_ok();
    let says = |name: &str, other: &str| {
        let others = ["beside.txt", other].map(str::as_bytes);
        HeldFiles::of(&folder).has_another_name(name.as_bytes(), others.into_iter())
    };
    fs::write(folder.join("beside.txt"), "one\n").unwrap();
    assert_eq!(says(name, other), finds_it, "{name:?} {other:?}");
    assert_eq!(says(other, name), finds_it, "{name:?} {other:?}");
    assert!(!says(name, name), "a name is no other than itself");
}

#[test]
fn another_name_of_a_file_is_the_disks_to_say() {
    is_told_by_the_disk(WHOLE, APART);
    is_told_by_the_disk("Note.txt", "note.txt");
    is_told_by_the_disk("stra\u{df}e", "STRASSE");
}

#[test]
fn a_second_link_to_a_text_is_another_file() {
    let folder = TestFolder::plain("another-link");
    fs::write(folder.join("a.txt"), "one\n").unwrap();
    fs::hard_link(folder.join("a.txt"), folder.join("b.txt")).unwrap();
    let others = [&b"b.txt"[..]];
    let held = HeldFiles::of(&folder);
    assert!(!held.has_another_name(b"a.txt", others.into_iter()));
}

/// What a Mac's disk takes for one, among others: each of these it was asked about.
#[test]
fn names_that_some_disk_takes_for_one_are_alike() {
    for names in [
        [WHOLE, APART],
        ["Note.txt", "nOTE.TXT"],
        ["\u{e9}t\u{e9}", "E\u{301}T\u{c9}"],
        ["stra\u{df}e", "STRASSE"],
        ["\u{1e9e}", "ss"],
        ["\u{3c2}", "\u{3a3}"],
        ["\u{17f}", "S"],
        ["\u{fb01}n", "FIN"],
    ] {
        let [name, other] = names.map(|name| alike(name.as_bytes()));
        assert_eq!(name, other, "{names:?}");
    }
    assert_ne!(alike(b"a.txt"), alike(b"b.txt"));
    assert_ne!(alike(b"\xff.txt"), alike(b"\xfe.txt"));
}
