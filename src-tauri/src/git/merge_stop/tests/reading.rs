//! What the screen is told of a stopped merge.

use super::*;
use crate::git::PageIndexes;

#[test]
fn nothing_unfinished_is_nothing_and_so_is_a_folder_with_no_repository() {
    let planted = Planted::new("merge-none", &[("a.txt", "one\n")]);
    assert_eq!(stopped(&planted), Value::Null);
    assert_eq!(asked(&planted), json!({"state": "none"}));
    let bare = crate::test_folder::TestFolder::plain("merge-no-repository");
    let vault = bare.to_string_lossy().into_owned();
    assert_eq!(git_stopped(vault.clone()), Ok(None));
    assert_eq!(git_merge_abort_ask(vault), Ok(None));
}

#[test]
fn a_merge_names_its_branch_its_conflicts_and_how_many_files_came_with_it() {
    let planted = usual("merge-read");
    let answer = stopped(&planted);
    assert_eq!(answer["operation"], "merge");
    assert_eq!(answer["from"], "side");
    assert_eq!(answer["clean"], 2);
    assert_eq!(answer["cleanPaths"], json!(["added.txt", "brought.txt"]));
    assert_eq!(answer["ready"], false);
    assert_eq!(answer["commands"], json!([]));
    assert_eq!(answer["abort"], "offered");
    assert_eq!(answer["heads"], 1);
    assert_eq!(answer["sides"], Value::Null);
    let file = &answer["files"][0];
    assert_eq!(answer["files"].as_array().unwrap().len(), 1);
    assert_eq!(file["path"], "a.txt");
    assert_eq!(file["shape"], "marks");
    assert_eq!(file["places"], 1);
    assert_eq!(file["settled"], Value::Null);
    assert_eq!(file["sides"], json!({"ours": 15, "theirs": 17}));
    assert_eq!(file["image"], false);
}

/// The stamp a row of the list has is the one the conflict has, so either press finds the file.
#[test]
fn a_conflict_has_the_stamp_of_its_row() {
    let planted = usual("merge-stamp");
    let rows = crate::git::repository_changes::repository_changes(
        &planted.vault(),
        &PageIndexes::default(),
    );
    let rows = json!(rows.unwrap());
    let mut rows = rows["rows"].as_array().unwrap().iter();
    let row = rows.find(|row| row["path"] == "a.txt").unwrap();
    assert_eq!(row["stamp"], file(&planted, "a.txt")["stamp"]);
}

/// Git takes the id in this file and no name, so the tree of the branch it names here is not what
/// the merge left on disk.
#[test]
fn a_name_where_git_notes_the_merged_tree_is_not_followed() {
    let planted = usual("merge-noted-tree");
    let before = stopped(&planted);
    fs::write(planted.work.join(".git/AUTO_MERGE"), "main\n").unwrap();
    assert_eq!(stopped(&planted), before);
}

#[test]
fn a_text_is_ready_without_an_end_mark_whatever_heading_it_has() {
    let planted = usual("merge-marks");
    for (text, is_ready) in [
        ("Heading\n=======\n\nours and theirs\n", true),
        ("one\nboth\n>>>>>>> side\n", false),
        ("<<<<<<< HEAD\none\n", false),
        ("", true),
    ] {
        planted.write("a.txt", text);
        let answer = stopped(&planted);
        assert_eq!(answer["ready"], is_ready, "{text}");
        let settled = is_ready.then_some("edited");
        assert_eq!(answer["files"][0]["settled"], json!(settled), "{text}");
    }
    planted.remove("a.txt");
    assert_eq!(stopped(&planted)["ready"], false);
}

#[test]
fn marks_are_looked_for_in_the_length_the_attributes_give_and_in_the_usual_one() {
    // Longer than what is read of any side.
    let rest = "a line of the text\n".repeat(100);
    let [before, ours, theirs] = ["two", "ours", "theirs"]
        .map(|line| format!("<<<<<<< a quotation\none\n{line}\nthree\n{rest}"));
    let sides = Sides {
        before: &[
            (".gitattributes", "*.md conflict-marker-size=20\n"),
            ("a.md", &before),
        ],
        ours: &[Write("a.md", ours.as_bytes())],
        theirs: &[Write("a.md", theirs.as_bytes())],
    };
    let planted = sides.stop("merge-marker-size");
    assert!(text(&planted, "a.md").unwrap().contains(&"<".repeat(20)));
    let open = file(&planted, "a.md");
    assert_eq!(open["shape"], "marks");
    assert_eq!(open["places"], 1);
    assert_eq!(open["settled"], Value::Null);
    planted.write("a.md", "<<<<<<< a quotation\none\n");
    assert_eq!(settled(&planted, "a.md"), "edited");
    planted.write("a.md", "<<<<<<< of no side\none\n");
    assert_eq!(file(&planted, "a.md")["settled"], Value::Null);
}

#[test]
fn a_file_without_marks_waits_for_a_choice_and_a_terminal_can_make_it() {
    let sides = Sides {
        before: &[
            ("a.png", "\0one"),
            ("gone.txt", COMMON),
            ("lost.txt", COMMON),
        ],
        ours: &[
            Write("a.png", b"\0two!"),
            Write("gone.txt", OURS),
            Remove("lost.txt"),
        ],
        theirs: &[
            Write("a.png", b"\0three!"),
            Remove("gone.txt"),
            Write("lost.txt", THEIRS),
        ],
    };
    let planted = sides.stop("merge-shapes");
    let shapes =
        ["a.png", "gone.txt", "lost.txt"].map(|path| file(&planted, path)["shape"].clone());
    assert_eq!(shapes, ["pickSide", "deletedThere", "deletedHere"]);
    let image = file(&planted, "a.png");
    assert_eq!(image["image"], true);
    assert_eq!(image["sides"], json!({"ours": 5, "theirs": 7}));
    assert_eq!(
        file(&planted, "lost.txt")["sides"],
        json!({"ours": null, "theirs": 17})
    );
    // Edited, but nobody has said which file goes in.
    planted.write("a.png", b"\0drawn by hand");
    assert_eq!(settled(&planted, "a.png"), Value::Null);
    planted.git(&["add", "a.png"]);
    planted.git(&["rm", "-q", "gone.txt"]);
    planted.git(&["add", "lost.txt"]);
    let settled = ["a.png", "gone.txt", "lost.txt"].map(|path| settled(&planted, path));
    assert_eq!(settled, ["edited", "deleted", "kept"]);
    assert_eq!(stopped(&planted)["ready"], true);
    // Written again since: what is staged is no longer what stands there.
    planted.write("a.png", b"\0drawn once more");
    assert_eq!(super::settled(&planted, "a.png"), Value::Null);
}

#[test]
fn a_picture_gives_the_bytes_of_either_side_and_nothing_else_has_one() {
    let sides = Sides {
        before: &[("a.png", "\0one"), ("a.txt", COMMON)],
        ours: &[Write("a.png", b"\0ours"), Write("a.txt", OURS)],
        theirs: &[Write("a.png", b"\0\xff\xfe theirs"), Write("a.txt", THEIRS)],
    };
    let planted = sides.stop("merge-picture");
    let of = |path: &str, side| picture(&planted.vault(), path, side);
    assert_eq!(of("a.png", ConflictSide::Ours), Ok(b"\0ours".to_vec()));
    assert_eq!(
        of("a.png", ConflictSide::Theirs),
        Ok(b"\0\xff\xfe theirs".to_vec())
    );
    for path in ["a.txt", "readme.txt", "../a.png", "missing.png"] {
        assert_eq!(
            of(path, ConflictSide::Ours),
            Err("git-no-picture".to_string())
        );
    }
}

#[test]
fn a_picture_of_nine_megabytes_or_of_a_secret_name_is_not_shown() {
    let large = vec![0; 9 * 1024 * 1024];
    let sides = Sides {
        before: &[
            ("large.png", "\0one"),
            (".env", "\0one"),
            ("id_rsa.png", "\0one"),
        ],
        ours: &[
            Write("large.png", b"\0ours"),
            Write(".env", b"\0ours"),
            Write("id_rsa.png", b"\0ours"),
        ],
        theirs: &[
            Write("large.png", &large),
            Write(".env", b"\0theirs"),
            Write("id_rsa.png", b"\0theirs"),
        ],
    };
    let planted = sides.stop("merge-large-picture");
    let shown = file(&planted, "large.png");
    assert_eq!(shown["image"], false);
    assert_eq!(
        shown["sides"],
        json!({"ours": 5, "theirs": 9 * 1024 * 1024})
    );
    for path in [".env", "id_rsa.png"] {
        let secret = file(&planted, path);
        assert_eq!(secret["image"], false, "{path}");
        assert_eq!(secret["sides"], json!({"ours": null, "theirs": null}));
    }
    let vault = planted.vault();
    for path in ["large.png", ".env", "id_rsa.png"] {
        assert!(picture(&vault, path, ConflictSide::Theirs).is_err());
    }
}

/// A side that stands in Git as a pointer has the size of the file it points at, and Git cannot put
/// the two together.
#[test]
fn a_pointer_of_git_lfs_gives_the_size_of_its_file_and_no_picture() {
    let pointer = |size: usize| {
        format!(
            "version https://git-lfs.example.invalid/spec/v1\noid sha256:4d7a{size}\nsize {size}\n"
        )
    };
    let (before, ours, theirs) = (pointer(1), pointer(2_000), pointer(3_000));
    let sides = Sides {
        before: &[("a.png", &before)],
        ours: &[Write("a.png", ours.as_bytes())],
        theirs: &[Write("a.png", theirs.as_bytes())],
    };
    let planted = sides.stop("merge-lfs");
    let shown = file(&planted, "a.png");
    assert_eq!(shown["shape"], "pickSide");
    assert_eq!(shown["sides"], json!({"ours": 2_000, "theirs": 3_000}));
    assert_eq!(shown["image"], false);
}

/// Both sides gave the file another name: Git lists three names for one file.
#[test]
fn a_name_that_both_sides_left_is_settled_once_nothing_stands_there() {
    let sides = Sides {
        before: &[("a.txt", COMMON)],
        ours: &[Move("a.txt", "ours.txt")],
        theirs: &[Move("a.txt", "theirs.txt")],
    };
    let planted = sides.stop("merge-both-renamed");
    assert_eq!(listed(&planted), ["a.txt", "ours.txt", "theirs.txt"]);
    assert_eq!(settled(&planted, "a.txt"), "deleted");
    assert_eq!(file(&planted, "ours.txt")["shape"], "deletedThere");
    assert_eq!(file(&planted, "theirs.txt")["shape"], "deletedHere");
}

/// Git tells it was made again by the name the prepared message gives the file.
#[test]
fn a_file_that_a_folder_displaced_is_listed_under_one_name_open_and_settled() {
    let sides = Sides {
        before: &[("readme.md", "x\n")],
        ours: &[Write("p/inside.txt", b"ours\n")],
        theirs: &[Write("p", b"theirs\n")],
    };
    let planted = sides.stop("merge-displaced");
    assert_eq!(listed(&planted), ["p~side"]);
    assert_eq!(choose(&planted, "p~side", Choice::Keep)["state"], "settled");
    assert_eq!(listed(&planted), ["p~side"]);
    assert_eq!(settled(&planted, "p~side"), "kept");
}

/// A merge driver, or an option of the person's own merge, settles what a merge made again does not.
#[test]
fn a_file_the_merge_itself_settled_is_no_conflict() {
    let sides = Sides {
        before: &[("a.txt", COMMON), ("both.log", "x\n")],
        ours: &[Write("a.txt", OURS), Write("both.log", b"x\nours\n")],
        theirs: &[Write("a.txt", THEIRS), Write("both.log", b"x\ntheirs\n")],
    };
    let planted = sides.commit("merge-own-driver");
    planted.write(".git/info/attributes", "*.log merge=union\n");
    planted.tries(&["merge", "side"]);
    assert_eq!(listed(&planted), ["a.txt"]);
    // Without the attribute the second merge stops at the log too.
    planted.remove(".git/info/attributes");
    planted.git(&["checkout", "--ours", "a.txt"]);
    planted.git(&["add", "a.txt"]);
    assert_eq!(listed(&planted), ["a.txt"]);
    let planted = sides.commit("merge-own-option");
    planted.git(&["merge", "-X", "ours", "--no-commit", "side"]);
    assert_eq!(listed(&planted), Vec::<String>::new());
    assert_eq!(stopped(&planted)["ready"], true);
}

#[test]
fn of_very_many_files_that_came_with_a_merge_some_are_named_and_all_counted() {
    let names: Vec<String> = (0..5_001).map(|at| format!("many/{at:04}.txt")).collect();
    let planted = Planted::unborn("merge-very-many");
    planted.two_sides("a.txt");
    // Into the index alone, so that only the merge writes them all to the disk.
    let added = |name: &String| {
        format!(
            "diff --git a/{name} b/{name}\nnew file mode 100644\n--- /dev/null\n+++ b/{name}\n@@ -0,0 +1 @@\n+new\n"
        )
    };
    planted.write(
        ".git/many.patch",
        names.iter().map(added).collect::<String>(),
    );
    planted.git(&["switch", "-q", "side"]);
    planted.git(&["apply", "--cached", ".git/many.patch"]);
    planted.git(&["commit", "-qm", "many"]);
    planted.git(&["switch", "-q", "main"]);
    assert!(!planted.tries(&["merge", "side"]), "the merge stops");
    let answer = stopped(&planted);
    assert_eq!(answer["clean"], 5_001);
    assert_eq!(answer["cleanPaths"], json!(names[..5_000]));
}

#[cfg(unix)]
#[test]
fn before_git_2_38_a_settled_file_stays_listed_until_atlas_closes() {
    let planted = usual("merge-old-git");
    let _old = with_git(&planted, "2.37.7", ":");
    let answer = stopped(&planted);
    assert_eq!(answer["abort"], "gitTooOld");
    assert_eq!(answer["files"][0]["shape"], "marks");
    assert_eq!(answer["clean"], 2);
    assert_eq!(answer["cleanPaths"], json!(["added.txt", "brought.txt"]));
    assert_eq!(
        choose(&planted, "a.txt", Choice::Theirs)["state"],
        "settled"
    );
    assert_eq!(settled(&planted, "a.txt"), "theirs");
    assert_eq!(choose(&planted, "a.txt", Choice::Ours)["state"], "settled");
    assert_eq!(settled(&planted, "a.txt"), "ours");
    assert_eq!(text(&planted, "a.txt").unwrap().as_bytes(), OURS);
    let command = "git merge --abort";
    assert_eq!(
        asked(&planted),
        json!({"state": "gitTooOld", "command": command})
    );
}

#[cfg(unix)]
#[test]
fn git_2_38_offers_the_abort() {
    let planted = usual("merge-first-git");
    let _first = with_git(&planted, "2.38.0", ":");
    assert_eq!(stopped(&planted)["abort"], "offered");
    assert_eq!(asked(&planted)["state"], "asks");
}

/// A pull is the one merge Atlas starts, and Git writes over an ignored file without a word.
#[test]
fn a_pull_brings_nothing_over_an_ignored_and_a_new_file() {
    let planted = Planted::new("merge-pull", &[("a.txt", "one\n"), ("b.txt", COMMON)]);
    planted.git(&["switch", "-qc", "theirs"]);
    planted.write("made.log", "theirs\n");
    make(&planted, &[Move("b.txt", "new.txt")]);
    planted.commit_all("theirs");
    planted.git(&["switch", "-q", "main"]);
    planted.write("a.txt", "ours\n");
    planted.commit_all("ours");
    let origin = planted.work.with_file_name("origin.git");
    let place = "../origin.git";
    planted.git(&["init", "-q", "--bare", "-b", "main", place]);
    planted.git(&["remote", "add", "origin", place]);
    planted.git(&["push", "-q", "origin", "theirs:main"]);
    planted.git(&["fetch", "-q"]);
    planted.git(&["branch", "-q", "--set-upstream-to=origin/main"]);
    planted.write(".git/info/exclude", "*.log\n");
    planted.write("made.log", "mine\n");
    planted.write("new.txt", "mine too\n");
    let before = Whole::of(&planted);
    let answer = json!(crate::git::test_support::presses::git_pull(planted.vault()).unwrap());
    assert_eq!(
        answer,
        json!({"ok": false, "inWay": ["made.log", "new.txt"]})
    );
    assert_eq!(Whole::of(&planted), before);
    assert_eq!(stopped(&planted), Value::Null);
    assert!(origin.exists());
}

#[cfg(unix)]
#[test]
fn a_merge_whose_note_is_no_plain_file_is_an_error() {
    let planted = usual("stop-note");
    let note = planted.work.join(".git/MERGE_HEAD");
    let moved = planted.work.join(".git/moved");
    fs::rename(&note, &moved).unwrap();
    std::os::unix::fs::symlink(&moved, &note).unwrap();
    let refused = git_stopped(planted.vault()).unwrap_err();
    assert!(refused.starts_with("git-command-failed"), "{refused}");
}
