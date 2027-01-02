//! The commit that ends a merge.

use super::*;

/// As the page sends it: every file with the stamp it was shown with.
pub(super) fn finish(planted: &Planted) -> Value {
    let shown = stopped(planted);
    finish_as_shown(planted, &shown)
}

fn finish_as_shown(planted: &Planted, shown: &Value) -> Value {
    let files = shown["files"].as_array().into_iter().flatten();
    let files = files.map(|file| serde_json::from_value(file.clone()).unwrap());
    json!(git_merge_finish(planted.vault(), files.collect()).unwrap())
}

fn parents(planted: &Planted) -> usize {
    let parents = planted.git(&["log", "-1", "--format=%P"]);
    parents.split(' ').count()
}

/// The commits are Mina's on every computer, whatever its settings are.
pub(super) fn with_a_name(planted: &Planted) {
    test_git_settings::set(
        &planted.work,
        &[
            ("user.name", "Mina"),
            ("user.email", "mina@example.invalid"),
        ],
    );
}

fn picture_and_text(label: &str) -> Planted {
    let sides = Sides {
        before: &[("a.png", "\0one"), ("a.md", COMMON), ("gone.txt", COMMON)],
        ours: &[
            Write("a.png", b"\0ours"),
            Write("a.md", OURS),
            Write("gone.txt", OURS),
        ],
        theirs: &[
            Write("a.png", b"\0theirs"),
            Write("a.md", THEIRS),
            Remove("gone.txt"),
        ],
    };
    let planted = sides.stop(label);
    with_a_name(&planted);
    planted
}

#[test]
fn an_untouched_picture_refuses_the_commit_and_the_last_choice_is_in_it() {
    let planted = picture_and_text("finish-picture");
    planted.write("a.md", "Heading\n=======\n\nboth\n");
    choose(&planted, "gone.txt", Choice::Delete);
    let before = Whole::of(&planted);
    assert_eq!(
        finish(&planted),
        json!({"state": "notReady", "paths": ["a.png"]})
    );
    assert_eq!(Whole::of(&planted), before);
    choose(&planted, "a.png", Choice::Ours);
    choose(&planted, "a.png", Choice::Theirs);
    let answer = finish(&planted);
    assert_eq!(answer["state"], "committed", "{answer}");
    assert_eq!(answer["alsoHeld"], json!([]));
    assert_eq!(answer["hash"], planted.git(&["rev-parse", "HEAD"]));
    assert_eq!(parents(&planted), 2);
    let of = |name: &str| planted.git(&["rev-parse", name]);
    assert_eq!(of("HEAD:a.png"), of("side:a.png"));
    assert_eq!(
        planted.git(&["show", "HEAD:a.md"]),
        "Heading\n=======\n\nboth"
    );
    assert_eq!(
        planted.git(&["ls-tree", "--name-only", "HEAD", "gone.txt"]),
        ""
    );
    assert_eq!(
        planted.git(&["log", "-1", "--format=%B"]),
        "Merge branch 'side'"
    );
    assert_as_committed(&planted);
    assert_eq!(stopped(&planted), Value::Null);
}

#[test]
fn a_file_with_a_mark_left_is_not_ready_and_one_written_since_is_named() {
    let planted = picture_and_text("finish-changed");
    choose(&planted, "a.png", Choice::Ours);
    choose(&planted, "gone.txt", Choice::Keep);
    planted.write("a.md", "one\nboth\n>>>>>>> side\n");
    assert_eq!(
        finish(&planted),
        json!({"state": "notReady", "paths": ["a.md"]})
    );
    planted.write("a.md", "one\nboth\n");
    let shown = stopped(&planted);
    assert_eq!(shown["ready"], true);
    planted.write("a.md", "one\nboth!\n");
    let before = Whole::of(&planted);
    let changed = json!({"state": "changed", "paths": ["a.md"]});
    assert_eq!(finish_as_shown(&planted, &shown), changed);
    // A file the page did not send was not shown.
    let of_none = finish_as_shown(&planted, &Value::Null);
    assert_eq!(of_none["paths"], json!(["a.md", "a.png", "gone.txt"]));
    assert_eq!(Whole::of(&planted), before);
    assert_eq!(finish(&planted)["state"], "committed");
}

/// Between the look at the files and their commit, while Atlas asks Git what is merged in.
#[cfg(unix)]
#[test]
fn a_file_written_while_the_commit_is_made_ready_is_named_and_the_merge_stays_stopped() {
    let planted = picture_and_text("finish-written");
    choose(&planted, "a.png", Choice::Ours);
    choose(&planted, "gone.txt", Choice::Keep);
    planted.write("a.md", "one\nboth\n");
    let shown = stopped(&planted);
    let before = Whole::of(&planted);
    let file = planted.work.join("a.md");
    let writes = format!(
        "case \" $* \" in *' --verify -q MERGE_HEAD '*) echo later > '{}';; esac",
        file.display()
    );
    let answer = {
        let _writing = with_git(&planted, "2.54.0", &writes);
        finish_as_shown(&planted, &shown)
    };
    assert_eq!(answer, json!({"state": "changed", "paths": ["a.md"]}));
    assert_eq!(text(&planted, "a.md").as_deref(), Some("later\n"));
    let after = Whole::of(&planted);
    assert_eq!((after.head, after.index), (before.head, before.index));
    assert_eq!(after.merge_head, before.merge_head);
}

/// Git takes the choice for a folder of another repository from the index alone.
#[test]
fn a_chosen_commit_of_another_repository_is_committed_and_not_the_one_on_disk() {
    let planted = Planted::new("finish-nested", &[("a.txt", "one\n")]);
    with_a_name(&planted);
    let folder = planted.nested("lib");
    planted.commit_all("with another repository");
    for (branch, text) in [("side", "theirs\n"), ("main", "ours\n")] {
        if branch == "side" {
            planted.git(&["switch", "-qc", branch]);
        } else {
            planted.git(&["switch", "-q", branch]);
            planted.git_in(&folder, &["checkout", "-q", "--detach", "HEAD~1"]);
        }
        fs::write(folder.join("inner.txt"), text).unwrap();
        planted.commit_in(&folder);
        planted.commit_all(branch);
    }
    assert!(!planted.tries(&["merge", "side"]));
    assert_eq!(file(&planted, "lib")["shape"], "pickSide");
    assert_eq!(finish(&planted)["state"], "notReady");
    assert_eq!(choose(&planted, "lib", Choice::Theirs)["state"], "settled");
    assert_eq!(settled(&planted, "lib"), "theirs");
    assert_eq!(finish(&planted)["state"], "committed");
    let of = |name: &str| planted.git(&["rev-parse", name]);
    assert_eq!(of("HEAD:lib"), of("side:lib"));
}

#[test]
fn a_merge_of_two_branches_is_one_commit_with_three_parents() {
    let planted = Planted::new("finish-several", &[("a.txt", COMMON)]);
    with_a_name(&planted);
    for name in ["first", "second"] {
        planted.git(&["switch", "-qc", name, "main"]);
        planted.write(&format!("{name}.txt"), "one\n");
        planted.commit_all(name);
    }
    planted.git(&["switch", "-q", "main"]);
    planted.write("own.txt", "own\n");
    planted.commit_all("own");
    planted.git(&["merge", "--no-commit", "first", "second"]);
    assert_eq!(finish(&planted)["state"], "committed");
    assert_eq!(parents(&planted), 3);
}

#[test]
fn nothing_but_a_merge_is_finished() {
    let planted = Planted::unborn("finish-other");
    planted.two_sides("a.txt");
    with_a_name(&planted);
    let changed = json!({"state": "changed", "paths": []});
    assert_eq!(finish(&planted), changed);
    planted.tries(&["cherry-pick", "side"]);
    planted.write("a.txt", "one\nboth\nthree\n");
    planted.git(&["add", "a.txt"]);
    let before = Whole::of(&planted);
    let answer = finish(&planted);
    assert_eq!(
        answer,
        json!({"state": "operation", "operation": "cherry-pick"})
    );
    assert_eq!(Whole::of(&planted), before);
}

#[cfg(unix)]
#[test]
fn a_hook_that_says_no_leaves_the_merge_as_it_stood() {
    use std::os::unix::fs::PermissionsExt;
    let planted = picture_and_text("finish-hook");
    choose(&planted, "a.png", Choice::Theirs);
    choose(&planted, "gone.txt", Choice::Keep);
    planted.write("a.md", "both\n");
    let hook = planted.work.join(".git/hooks/pre-commit");
    planted.write(".git/hooks/pre-commit", "#!/bin/sh\necho no >&2\nexit 1\n");
    fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
    let before = Whole::of(&planted);
    let answer = finish(&planted);
    assert_eq!(
        (&answer["state"], &answer["by"]),
        (&json!("refused"), &json!("hook"))
    );
    assert_eq!(Whole::of(&planted), before);
    assert_eq!(stopped(&planted)["ready"], true);
}

/// A text about marks, in a file of both sides and in a new one of the person's own.
const ABOUT_MARKS: &str = "Look for\n<<<<<<< HEAD\nand\n>>>>>>> branch\n";

/// Another program staged the file with its marks, and no list says that it was in conflict.
#[test]
fn a_file_that_holds_its_marks_is_finished_by_no_press() {
    let about = [("about.md", ABOUT_MARKS)];
    let sides = Sides {
        before: &[("a.txt", COMMON), about[0]],
        ours: &[Write("a.txt", OURS)],
        theirs: &[Write("a.txt", THEIRS)],
    };
    let planted = sides.stop("finish-with-marks");
    with_a_name(&planted);
    planted.write(".git/MERGE_MSG", "Merge branch 'side'\n");
    planted.write("about.md", format!("{ABOUT_MARKS}more\n"));
    planted.write("new.md", ABOUT_MARKS);
    planted.git(&["add", "--all"]);
    assert_eq!(listed(&planted), ["a.txt"]);
    assert_eq!(stopped(&planted)["ready"], false);
    let not_ready = json!({"state": "notReady", "paths": ["a.txt"]});
    assert_eq!(finish(&planted), not_ready);
    assert_eq!(
        choose(&planted, "a.txt", Choice::Theirs)["state"],
        "settled"
    );
    assert_eq!(finish(&planted)["state"], "committed");
    assert_eq!(text(&planted, "a.txt").unwrap().as_bytes(), THEIRS);
    assert_as_committed(&planted);
}

/// Colors would be part of a name that Git prints.
#[test]
fn a_config_that_asks_for_colors_hides_no_mark() {
    let planted = usual("finish-colors");
    with_a_name(&planted);
    planted.git(&["config", "color.ui", "always"]);
    planted.write(".git/MERGE_MSG", "Merge branch 'side'\n");
    planted.git(&["add", "--all"]);
    assert_eq!(listed(&planted), ["a.txt"]);
    let not_ready = json!({"state": "notReady", "paths": ["a.txt"]});
    assert_eq!(finish(&planted), not_ready);
}

/// Git wrote the marks as the attributes were, and the merge brings others.
#[test]
fn marks_are_found_in_the_length_of_before_the_merge_too() {
    const LONG: &str = "*.txt conflict-marker-size=20\n";
    let brings = [("a.txt", COMMON)];
    let removes = [("a.txt", COMMON), (".gitattributes", LONG)];
    let long = [
        Write("a.txt", THEIRS),
        Write(".gitattributes", LONG.as_bytes()),
    ];
    let usual = [Write("a.txt", THEIRS), Remove(".gitattributes")];
    for (label, before, theirs, length) in [
        ("finish-brings-length", &brings[..], &long, 7),
        ("finish-removes-length", &removes[..], &usual, 20),
    ] {
        let sides = Sides {
            before,
            ours: &[Write("a.txt", OURS)],
            theirs,
        };
        let planted = sides.stop(label);
        with_a_name(&planted);
        let mark = format!("{} HEAD", "<".repeat(length));
        assert!(text(&planted, "a.txt").unwrap().contains(&mark), "{label}");
        let not_ready = json!({"state": "notReady", "paths": ["a.txt"]});
        for acts in ["open", "staged", "staged without a list"] {
            if acts != "open" {
                planted.git(&["add", "--all"]);
            }
            if acts == "staged without a list" {
                planted.write(".git/MERGE_MSG", "Merge branch 'side'\n");
            }
            let shown = stopped(&planted);
            let open = &shown["files"][0];
            let seen = [&open["shape"], &open["places"], &open["settled"]];
            assert_eq!(json!(seen), json!(["marks", 1, null]), "{label} {acts}");
            assert_eq!(finish(&planted), not_ready, "{label} {acts}");
        }
        planted.write("a.txt", "settled\n");
        assert_eq!(finish(&planted)["state"], "committed", "{label}");
    }
}

/// Nothing makes the merge again there, and Atlas had not seen the conflict before it was staged.
#[cfg(unix)]
#[test]
fn before_git_2_38_a_file_that_holds_its_marks_is_named() {
    let planted = usual("finish-with-marks-old");
    with_a_name(&planted);
    planted.git(&["add", "a.txt"]);
    let _old = with_git(&planted, "2.37.7", ":");
    assert_eq!(listed(&planted), Vec::<String>::new());
    let not_ready = json!({"state": "notReady", "paths": ["a.txt"]});
    assert_eq!(finish(&planted), not_ready);
    planted.write("a.txt", "settled\n");
    planted.git(&["add", "a.txt"]);
    assert_eq!(finish(&planted)["state"], "committed");
}

/// Git writes a name with a line break over two lines of its list.
#[cfg(unix)]
#[test]
fn every_conflict_is_listed_where_a_name_breaks_the_line() {
    test_folder::allow_names_windows_cannot_have();
    let names = ["a.txt", "b\nx.txt", "c\n#\ta.txt", "z.txt"];
    let before = names.map(|name| (name, COMMON));
    let ours = names.map(|name| Write(name, OURS));
    let theirs = names.map(|name| Write(name, THEIRS));
    let planted = Sides {
        before: &before,
        ours: &ours,
        theirs: &theirs,
    }
    .stop("finish-line-break");
    with_a_name(&planted);
    assert_eq!(listed(&planted), names);
    planted.git(&["add", "--all"]);
    assert_eq!(listed(&planted), names);
    let not_ready = json!({"state": "notReady", "paths": names});
    assert_eq!(finish(&planted), not_ready);
    for name in names {
        choose(&planted, name, Choice::Theirs);
    }
    assert_eq!(listed(&planted), names);
    assert_eq!(finish(&planted)["state"], "committed");
    for name in names {
        assert_eq!(text(&planted, name).unwrap().as_bytes(), THEIRS, "{name}");
    }
    assert_as_committed(&planted);
}

/// Another program finishes the merge once Atlas has checked it. The commit is that one's, and
/// nothing of the merge comes back.
#[cfg(unix)]
#[test]
fn a_merge_that_another_program_finished_first_is_not_finished_again() {
    let planted = usual("finish-overtaken");
    with_a_name(&planted);
    // In an editor, so that the press itself stages it.
    planted.write("a.txt", "settled\n");
    let shown = stopped(&planted);
    let work = planted.work.display();
    let finishes = format!(
        "case \" $* \" in *' commit '*) git -C '{work}' commit -qm 'by another program';; esac"
    );
    let answer = {
        let _finishing = with_git(&planted, "2.54.0", &finishes);
        finish_as_shown(&planted, &shown)
    };
    assert_eq!(answer, json!({"state": "changed", "paths": []}));
    let subjects = planted.git(&["log", "--first-parent", "--format=%s"]);
    assert_eq!(subjects, "by another program\nours\ncommon");
    assert_eq!(parents(&planted), 2);
    assert_eq!(planted.git(&["ls-files", "--unmerged"]), "");
    assert_eq!(text(&planted, "a.txt").as_deref(), Some("settled\n"));
    assert_as_committed(&planted);
}
