//! Files Git was told to assume unchanged. Status leaves their edits out, and a commit that names
//! one stores it.

use super::*;

/// `marked.txt` is committed and marked with `flag`; `a.txt` has a change Git sees.
fn marked(label: &str, flag: &str) -> Planted {
    let files = [("marked.txt", "one\n"), ("a.txt", "one\n")];
    let planted = Planted::with_a_name(label, &files);
    planted.git(&["update-index", flag, "marked.txt"]);
    planted.write("a.txt", "two\n");
    planted
}

/// The marked file is refused, and a commit of another leaves it as the last commit has it.
#[track_caller]
fn stays_out(planted: &Planted) {
    let shown = planted.shown(&["a.txt", "marked.txt"]);
    let expected = json!({
        "state": "notAllowed",
        "files": [{ "path": "marked.txt", "why": "lineEnds" }],
    });
    planted.refuses(expected, || planted.press(shown));
    assert_only_what_was_chosen(planted, &planted.commit(&["a.txt"]), 1);
    assert_eq!(planted.git(&["show", "HEAD:marked.txt"]), "one");
}

#[test]
fn an_edit_behind_the_mark_goes_in_only_once_the_mark_is_gone() {
    let planted = marked("unseen-edit", "--assume-unchanged");
    planted.write("marked.txt", "another size\n");
    stays_out(&planted);
    assert_eq!(planted.status(), [""; 0], "Git does not show it");
    planted.git(&["update-index", "--no-assume-unchanged", "marked.txt"]);
    assert_eq!(planted.status(), [" M marked.txt"]);
    assert_only_what_was_chosen(&planted, &planted.commit(&["marked.txt"]), 1);
}

#[test]
fn a_file_removed_behind_the_mark_is_refused_too() {
    let planted = marked("unseen-gone", "--assume-unchanged");
    planted.remove("marked.txt");
    stays_out(&planted);
}

/// Announced with `git add -N` under its new name, Git pairs the two.
#[test]
fn a_file_moved_behind_the_mark_is_refused_too() {
    let planted = marked("unseen-moved", "--assume-unchanged");
    fs::rename(
        planted.work.join("marked.txt"),
        planted.work.join("moved.txt"),
    )
    .unwrap();
    planted.git(&["add", "-N", "moved.txt"]);
    stays_out(&planted);
}

/// Neither time nor size tells such an edit, so its content is compared.
#[test]
fn an_edit_of_the_same_size_in_the_second_of_the_index_is_refused_too() {
    let planted = marked("unseen-same-second", "--no-assume-unchanged");
    planted.git(&["config", "core.trustCtime", "false"]);
    let earlier = std::time::SystemTime::now() - Duration::from_mins(1);
    planted.put_time("marked.txt", earlier);
    planted.git(&["update-index", "-q", "--refresh"]);
    planted.git(&["update-index", "--assume-unchanged", "marked.txt"]);
    planted.write("marked.txt", "two\n");
    planted.put_time("marked.txt", earlier);
    planted.put_time(".git/index", earlier);
    stays_out(&planted);
}

/// Git writes a split index as two files, and Atlas leaves none of its own beside them.
#[test]
fn a_split_index_is_read_and_written_as_a_whole_one() {
    let planted = marked("unseen-split", "--assume-unchanged");
    planted.git(&["config", "core.splitIndex", "true"]);
    planted.git(&["config", "splitIndex.maxPercentChange", "0"]);
    planted.git(&["update-index", "--split-index"]);
    planted.write("marked.txt", "two\n");
    stays_out(&planted);
}

/// Written again with the text Git has, or left out of the checkout: neither is a change.
#[test]
fn a_marked_file_without_an_edit_a_commit_would_hold_has_no_row() {
    for (label, flag, text) in [
        ("unseen-same", "--assume-unchanged", "one\n"),
        ("unseen-skip", "--skip-worktree", "two\n"),
    ] {
        let planted = marked(label, flag);
        planted.remove("marked.txt");
        planted.write("marked.txt", text);
        let rows = Listing::read(&planted.work).unwrap().files;
        assert_eq!(rows.len(), 1, "{label}: {rows:?}");
        assert_only_what_was_chosen(&planted, &planted.commit(&["a.txt"]), 1);
        assert_eq!(planted.git(&["show", "HEAD:marked.txt"]), "one", "{label}");
    }
}
