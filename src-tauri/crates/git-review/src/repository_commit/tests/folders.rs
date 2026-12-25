//! A file where a folder was, and a folder where a file was: Git's names stand for all below them.

use super::*;

/// Git reads the old name as the folder, so the file goes with one of the folder's and is named.
#[test]
fn a_file_replaced_by_a_folder_goes_in_with_a_file_of_the_folder_and_not_alone() {
    let planted = Planted::with_a_name("commit-file-to-folder", &[("x", "one\n"), ("k", "1\n")]);
    planted.remove("x");
    planted.write("x/y.md", "two\n");
    planted.write("x/left.md", "left\n");
    planted.write("x/staged.md", "staged\n");
    planted.git(&["add", "x/staged.md"]);
    for chosen in [&["x"][..], &["x", "x/y.md"]] {
        let shown = planted.shown(chosen);
        let refused =
            json!({ "state": "notAllowed", "files": [{ "path": "x", "why": "lineEnds" }] });
        planted.refuses(refused, || planted.press(shown));
    }
    let answer = planted.commit(&["x/y.md"]);
    assert_eq!(
        answer["alsoHeld"],
        json!([{ "path": "x", "oldPath": null }])
    );
    assert_eq!(answer["stillStaged"], json!([]));
    assert_eq!(planted.last_commit(), ["D x", "A x/y.md"]);
    assert_eq!(planted.status(), ["A  x/staged.md", "?? x/left.md"]);
}

/// A rename into a folder of the old name takes the old file along by itself.
#[test]
fn a_file_moved_into_a_folder_of_its_own_name_goes_in_alone() {
    let text = numbered(12);
    let planted = Planted::with_a_name("commit-into-folder", &[("x", text.as_str())]);
    planted.git(&["mv", "x", "y"]);
    fs::create_dir(planted.work.join("x")).unwrap();
    planted.git(&["mv", "y", "x/y.md"]);
    planted.write("x/left.md", "left\n");
    let answer = planted.commit(&["x/y.md"]);
    assert_only_what_was_chosen(&planted, &answer, 1);
    assert_eq!(planted.last_commit(), ["D x", "A x/y.md"]);
}

/// The folder cannot stay beside the file, so the commit takes it away and says so.
#[test]
fn a_folder_replaced_by_a_file_names_what_went_with_it() {
    let files = [("x/a", "one\n"), ("x/b", "one\n")];
    let planted = Planted::with_a_name("commit-folder-to-file", &files);
    fs::remove_dir_all(planted.work.join("x")).unwrap();
    planted.write("x", "two\n");
    let answer = planted.commit(&["x", "x/a"]);
    assert_eq!(
        answer["alsoHeld"],
        json!([{ "path": "x/b", "oldPath": null }])
    );
    assert_eq!(planted.last_commit(), ["A x", "D x/a", "D x/b"]);
    assert_eq!(planted.status(), [""; 0]);
}

/// `add -N` takes the folder's entries out of the index, and one holds a text that is nowhere else.
#[cfg(unix)]
#[test]
fn a_refused_commit_puts_back_what_a_new_file_pushed_out_of_the_index() {
    let files = [("x/a", "one\n"), ("y", "one\n")];
    let planted = Planted::with_a_name("commit-pushed-out", &files);
    planted.write("x/a", "staged, and nowhere else\n");
    planted.write("y", "staged too\n");
    planted.git(&["add", "x/a", "y"]);
    fs::remove_dir_all(planted.work.join("x")).unwrap();
    planted.write("x", "a file\n");
    planted.remove("y");
    planted.write("y/z.txt", "in a folder\n");
    planted.hook("pre-commit", "exit 1");
    let shown = planted.shown(&["x", "y/z.txt"]);
    let refused = json!({ "state": "refused", "by": "hook", "output": [], "stillStaged": [] });
    planted.refuses(refused, || planted.press(shown));
}
