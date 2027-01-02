//! A side chosen, a file kept or deleted, and the edit such a press replaces.

use super::*;
use crate::PageIndexes;
use git_review::repository_changes::repository_changes;

/// A picture both changed, and one file each side deleted.
fn three(label: &str) -> Planted {
    let sides = Sides {
        before: &[
            ("a.png", "\0one"),
            ("gone.txt", COMMON),
            ("folder/lost.txt", COMMON),
        ],
        ours: &[
            Write("a.png", b"\0ours"),
            Write("gone.txt", OURS),
            Remove("folder/lost.txt"),
        ],
        theirs: &[
            Write("a.png", b"\0theirs"),
            Remove("gone.txt"),
            Write("folder/lost.txt", THEIRS),
        ],
    };
    sides.stop(label)
}

fn bytes(planted: &Planted, path: &str) -> Vec<u8> {
    fs::read(planted.work.join(path)).unwrap()
}

fn done() -> Value {
    json!({"state": "settled", "putBack": null})
}

#[test]
fn a_side_stands_on_disk_and_in_the_index_and_the_other_can_still_be_chosen() {
    let planted = three("settle-side");
    assert_eq!(choose(&planted, "a.png", Choice::Theirs), done());
    assert_eq!(bytes(&planted, "a.png"), b"\0theirs");
    assert_eq!(planted.git(&["ls-files", "-u", "a.png"]), "");
    assert_eq!(planted.git(&["diff", "--name-only", "--", "a.png"]), "");
    assert_eq!(
        planted.git(&["rev-parse", ":a.png"]),
        planted.git(&["rev-parse", "side:a.png"])
    );
    assert_eq!(settled(&planted, "a.png"), "theirs");
    assert_eq!(choose(&planted, "a.png", Choice::Ours), done());
    assert_eq!(bytes(&planted, "a.png"), b"\0ours");
    assert_eq!(settled(&planted, "a.png"), "ours");
}

/// Two pictures of one size, chosen one right after the other, differ in nothing but their bytes, and
/// what is read beside another Git's lock tells the choice all the same.
#[test]
fn a_read_after_a_choice_names_it_however_alike_the_sides_are_and_whoever_writes() {
    const OURS: &[u8] = &[5; 18_000];
    const THEIRS: &[u8] = &[7; 18_000];
    let sides = Sides {
        before: &[("logo.png", "\0one")],
        ours: &[Write("logo.png", OURS)],
        theirs: &[Write("logo.png", THEIRS)],
    };
    let planted = sides.stop("settle-alike");
    let lock = planted.work.join(".git/index.lock");
    let sides = [
        (Choice::Theirs, "theirs", THEIRS),
        (Choice::Ours, "ours", OURS),
        (Choice::Theirs, "theirs", THEIRS),
    ];
    for (choice, name, whole) in sides {
        assert_eq!(choose(&planted, "logo.png", choice), done());
        fs::write(&lock, "").unwrap();
        let listed = json!(repository_changes(&planted.vault(), &PageIndexes::default()).unwrap());
        assert_eq!(listed["lock"]["forSeconds"], 0);
        assert_eq!(settled(&planted, "logo.png"), name);
        fs::remove_file(&lock).unwrap();
        assert!(bytes(&planted, "logo.png") == whole, "{name}");
    }
}

#[test]
fn a_file_one_side_deleted_is_kept_or_deleted_and_the_choice_can_change() {
    let planted = three("settle-deleted");
    for path in ["gone.txt", "folder/lost.txt"] {
        let whole = bytes(&planted, path);
        assert_eq!(choose(&planted, path, Choice::Keep), done());
        assert_eq!(settled(&planted, path), "kept");
        assert_eq!(choose(&planted, path, Choice::Delete), done());
        assert_eq!(settled(&planted, path), "deleted");
        assert!(!planted.work.join(path).exists());
        assert_eq!(planted.git(&["ls-files", "--", path]), "");
        assert_eq!(choose(&planted, path, Choice::Keep), done());
        assert_eq!(bytes(&planted, path), whole);
        assert_eq!(settled(&planted, path), "kept");
    }
    choose(&planted, "folder/lost.txt", Choice::Delete);
    assert!(!planted.work.join("folder").exists());
}

/// Marks that Git left are nobody's text, and neither is either side.
#[test]
fn a_text_with_marks_goes_to_a_side_with_nothing_held() {
    let planted = usual("settle-marks");
    assert_eq!(choose(&planted, "a.txt", Choice::Theirs), done());
    assert_eq!(bytes(&planted, "a.txt"), THEIRS);
    assert_eq!(settled(&planted, "a.txt"), "theirs");
    // Git writes other names after the marks when a person asks for the file as it was.
    planted.git(&["checkout", "--merge", "a.txt"]);
    assert!(text(&planted, "a.txt").unwrap().contains("<<<<<<< ours"));
    assert_eq!(settled(&planted, "a.txt"), Value::Null);
    assert_eq!(choose(&planted, "a.txt", Choice::Ours), done());
    assert_eq!(bytes(&planted, "a.txt"), OURS);
}

#[test]
fn an_edit_is_held_and_put_back_with_the_file_open_again() {
    let planted = three("settle-edit");
    planted.write("gone.txt", "one\nedited here\r\n");
    let answer = choose(&planted, "gone.txt", Choice::Delete);
    assert!(!planted.work.join("gone.txt").exists());
    assert_eq!(
        put_back(&planted, &answer),
        json!({"state": "back", "unstaged": false})
    );
    assert_eq!(bytes(&planted, "gone.txt"), b"one\nedited here\r\n");
    assert_eq!(settled(&planted, "gone.txt"), Value::Null);

    planted.write("a.png", b"\0by hand");
    let answer = choose(&planted, "a.png", Choice::Theirs);
    assert_eq!(bytes(&planted, "a.png"), b"\0theirs");
    assert_eq!(
        put_back(&planted, &answer),
        json!({"state": "back", "unstaged": false})
    );
    assert_eq!(bytes(&planted, "a.png"), b"\0by hand");
    assert_eq!(settled(&planted, "a.png"), Value::Null);
    assert_eq!(stopped(&planted)["ready"], false);
}

/// A note behind a mark is somebody's text. What Git itself writes there never is, whichever of its
/// commands wrote it.
#[test]
fn an_edit_on_the_line_of_a_mark_is_held() {
    type Before = fn(&Planted);
    let befores: [(&str, Before); 4] = [
        ("as the merge left it", |_| {}),
        ("staged with its marks", |planted| {
            planted.git(&["add", "a.txt"]);
        }),
        ("its marks written again", |planted| {
            planted.git(&["checkout", "--merge", "a.txt"]);
        }),
        ("written again once settled", |planted| {
            choose(planted, "a.txt", Choice::Ours);
            planted.git(&["checkout", "--merge", "a.txt"]);
        }),
    ];
    for (what, before) in befores {
        let planted = usual("settle-label");
        before(&planted);
        let answer = choose(&planted, "a.txt", Choice::Theirs);
        assert_eq!(answer, done(), "{what}");

        let planted = usual("settle-label");
        before(&planted);
        let text = text(&planted, "a.txt").unwrap();
        let noted = text.replacen(">>>>>>> ", ">>>>>>> ask Mina about ", 1);
        assert_ne!(noted, text);
        planted.write("a.txt", &noted);
        let answer = choose(&planted, "a.txt", Choice::Theirs);
        assert_eq!(
            put_back(&planted, &answer),
            json!({"state": "back", "unstaged": false})
        );
        assert_eq!(bytes(&planted, "a.txt"), noted.as_bytes(), "{what}");
    }
}

#[test]
fn an_edit_that_cannot_be_held_is_asked_about_first() {
    let planted = three("settle-full");
    planted.write("gone.txt", "edited\n");
    planted.write("a.png", b"\0by hand");
    fill_the_store(&planted);
    let before = Whole::of(&planted);
    for (path, choice) in [("gone.txt", Choice::Delete), ("a.png", Choice::Ours)] {
        assert_eq!(choose(&planted, path, choice), json!({"state": "asks"}));
        assert_eq!(Whole::of(&planted), before);
        assert_eq!(
            press(&planted, path, choice, Some(false)),
            json!({"state": "asks"})
        );
    }
    assert_eq!(
        press(&planted, "gone.txt", Choice::Delete, Some(true)),
        done()
    );
    assert!(!planted.work.join("gone.txt").exists());
    // Nothing of a side is lost, so nothing is asked.
    choose(&planted, "folder/lost.txt", Choice::Keep);
    assert_eq!(choose(&planted, "folder/lost.txt", Choice::Delete), done());
}

#[test]
fn a_press_over_a_file_that_changed_since_does_nothing() {
    let planted = three("settle-changed");
    let shown = file(&planted, "a.png")["stamp"]
        .as_str()
        .unwrap()
        .to_string();
    planted.write("a.png", b"\0sixth");
    let before = Whole::of(&planted);
    let press = |path: &str, stamp: &str, choice| {
        let (path, stamp) = (path.to_string(), stamp.to_string());
        json!(git_conflict_settle(planted.vault(), path, stamp, choice, None).unwrap())
    };
    let changed = json!({"state": "changed"});
    assert_eq!(press("a.png", &shown, Choice::Theirs), changed);
    let now = file(&planted, "a.png")["stamp"]
        .as_str()
        .unwrap()
        .to_string();
    // A file has the choices of its shape, and a name that is in no conflict has none.
    assert_eq!(press("a.png", &now, Choice::Delete), changed);
    assert_eq!(press("a.png", &now, Choice::Keep), changed);
    for path in ["readme.txt", "../a.png", "folder", ""] {
        assert_eq!(press(path, &now, Choice::Theirs), changed);
    }
    assert_eq!(Whole::of(&planted), before);
}

/// What stands in the way of a file that comes back is somebody's too.
#[test]
fn a_folder_where_the_file_was_is_never_replaced() {
    let planted = three("settle-folder");
    planted.remove("gone.txt");
    planted.write("gone.txt/mine.txt", "mine\n");
    let answer = choose(&planted, "gone.txt", Choice::Delete);
    assert_eq!(
        text(&planted, "gone.txt/mine.txt").as_deref(),
        Some("mine\n"),
        "{answer}"
    );
    assert_eq!(
        choose(&planted, "gone.txt", Choice::Keep),
        json!({"state": "changed"})
    );
    assert_eq!(
        text(&planted, "gone.txt/mine.txt").as_deref(),
        Some("mine\n")
    );
}

/// A file where the path needs a folder: Git would delete it to make one.
#[test]
fn a_file_where_the_folder_was_is_never_replaced() {
    let planted = three("settle-file-for-folder");
    planted.remove("folder/lost.txt");
    let _ = fs::remove_dir(planted.work.join("folder"));
    planted.write("folder", "mine\n");
    let before = Whole::of(&planted);
    assert_eq!(
        choose(&planted, "folder/lost.txt", Choice::Keep),
        json!({"state": "changed"})
    );
    assert_eq!(Whole::of(&planted), before);
}

#[test]
fn a_choice_leaves_every_other_file_and_entry_alone() {
    let planted = three("settle-others");
    planted.write("readme.txt", "staged\n");
    planted.git(&["add", "readme.txt"]);
    planted.write("readme.txt", "on disk\n");
    planted.write("new.txt", "new\n");
    let before = Whole::of(&planted);
    choose(&planted, "a.png", Choice::Theirs);
    let after = Whole::of(&planted);
    for name in ["readme.txt", "new.txt", "gone.txt", "folder/lost.txt"] {
        assert_eq!(after.files[name], before.files[name], "{name}");
        let of = |whole: &Whole| -> Vec<String> {
            let lines = whole.index.lines().filter(|line| line.ends_with(name));
            lines.map(str::to_string).collect()
        };
        assert_eq!(of(&after), of(&before), "{name}");
    }
    assert_eq!(after.head, before.head);
    assert_eq!(after.merge_head, before.merge_head);
}

/// More than the store takes: a side can be chosen, and only an edit has to be asked about.
#[test]
fn a_file_of_nine_megabytes_can_be_settled() {
    let large = |first: u8| [&[0, first][..], &vec![b'x'; 9 * 1024 * 1024]].concat();
    let (ours, theirs) = (large(1), large(2));
    let sides = Sides {
        before: &[("a.png", "\0one")],
        ours: &[Write("a.png", &ours)],
        theirs: &[Write("a.png", &theirs)],
    };
    let planted = sides.stop("settle-large");
    assert_eq!(choose(&planted, "a.png", Choice::Theirs), done());
    assert!(bytes(&planted, "a.png") == theirs);
    planted.write("a.png", large(3));
    assert_eq!(
        choose(&planted, "a.png", Choice::Ours),
        json!({"state": "asks"})
    );
    assert_eq!(press(&planted, "a.png", Choice::Ours, Some(true)), done());
    assert!(bytes(&planted, "a.png") == ours);
    planted.write("a.png", large(3));
    assert_eq!(aborted(&planted, &asked(&planted))["state"], "aborted");
    assert_as_committed(&planted);
}

/// Names that Git prints otherwise unless it is asked for them whole.
#[test]
fn a_name_in_hangul_and_one_that_looks_like_an_option_are_settled() {
    #[cfg(not(windows))]
    test_folder::allow_names_windows_cannot_have();
    let sides = Sides {
        before: &[
            ("지도.txt", COMMON),
            ("-rf", COMMON),
            ("a b\"c.txt", COMMON),
        ],
        ours: &[
            Write("지도.txt", OURS),
            Write("-rf", OURS),
            Write("a b\"c.txt", OURS),
        ],
        theirs: &[
            Write("지도.txt", THEIRS),
            Write("-rf", THEIRS),
            Write("a b\"c.txt", THEIRS),
        ],
    };
    if cfg!(windows) {
        return;
    }
    let planted = sides.stop("settle-names");
    for path in ["지도.txt", "-rf", "a b\"c.txt"] {
        assert_eq!(choose(&planted, path, Choice::Theirs), done(), "{path}");
        assert_eq!(bytes(&planted, path), THEIRS);
        assert_eq!(settled(&planted, path), "theirs");
    }
}

#[cfg(unix)]
mod on_unix {
    use std::os::unix::fs::{PermissionsExt, symlink};

    use super::*;

    #[test]
    fn a_changed_permission_is_an_edit_and_comes_back() {
        let planted = three("settle-mode");
        let picture = planted.work.join("a.png");
        fs::set_permissions(&picture, fs::Permissions::from_mode(0o755)).unwrap();
        let answer = choose(&planted, "a.png", Choice::Theirs);
        assert!(!can_run(&picture));
        assert_eq!(
            put_back(&planted, &answer),
            json!({"state": "back", "unstaged": false})
        );
        assert_eq!(bytes(&planted, "a.png"), b"\0ours");
        assert!(can_run(&picture));
    }

    /// A link in the place of the file is taken for what it is, and what it names stays untouched.
    #[test]
    fn a_link_is_never_followed() {
        let planted = three("settle-link");
        let outside = planted.work.with_file_name("outside.txt");
        fs::write(&outside, "outside\n").unwrap();
        planted.remove("a.png");
        symlink(&outside, planted.work.join("a.png")).unwrap();
        let answer = choose(&planted, "a.png", Choice::Theirs);
        assert_eq!(answer["state"], "settled");
        assert!(answer["putBack"].is_u64());
        assert_eq!(fs::read_to_string(&outside).unwrap(), "outside\n");
        assert_eq!(bytes(&planted, "a.png"), b"\0theirs");
        assert!(!planted.work.join("a.png").is_symlink());
    }

    /// Git refuses after the edit was set aside.
    #[test]
    fn a_press_that_git_refuses_leaves_everything_as_it_was() {
        let planted = three("settle-refused");
        planted.write("a.png", b"\0by hand");
        let stamp = file(&planted, "a.png")["stamp"]
            .as_str()
            .unwrap()
            .to_string();
        let before = Whole::of(&planted);
        for refused in ["update-index", "restore"] {
            let refuses = format!(
                "for argument in \"$@\"; do [ \"$argument\" = {refused} ] && \
                 {{ echo 'fatal: refused' >&2; exit 128; }}; done"
            );
            let _refusing = with_git(&planted, "2.54.0", &refuses);
            let (path, stamp) = ("a.png".to_string(), stamp.clone());
            let answer = git_conflict_settle(planted.vault(), path, stamp, Choice::Theirs, None);
            assert!(answer.is_err(), "{refused}");
            assert_eq!(Whole::of(&planted), before, "{refused}");
        }
        assert_eq!(held(&planted), 0);
    }

    /// Written by another program after the press read the file and before it took it away.
    #[test]
    fn a_write_during_the_press_stops_it_and_stands() {
        let planted = three("settle-write-during");
        planted.write("a.png", b"\0by hand");
        let before = Whole::of(&planted);
        let picture = planted.work.join("a.png");
        let read = planted.work.with_file_name("read");
        let writes = format!(
            "case \" $* \" in *' hash-object '*) touch '{read}';; \
             *' ls-files '*) [ -e '{read}' ] && printf 'agent' > '{picture}';; esac",
            read = read.display(),
            picture = picture.display()
        );
        let stamp = file(&planted, "a.png")["stamp"]
            .as_str()
            .unwrap()
            .to_string();
        let answer = {
            let _writing = with_git(&planted, "2.54.0", &writes);
            let path = "a.png".to_string();
            git_conflict_settle(planted.vault(), path, stamp, Choice::Theirs, None)
        };
        assert_eq!(bytes(&planted, "a.png"), b"agent");
        assert_eq!(json!(answer.unwrap()), json!({"state": "changed"}));
        let after = Whole::of(&planted);
        assert_eq!((after.index, after.marks), (before.index, before.marks));
        assert_eq!(held(&planted), 0);
    }

    fn held(planted: &Planted) -> usize {
        let held = git_review::test_support::presses::git_held_texts(planted.vault());
        held.unwrap().unwrap().len()
    }

    #[test]
    fn a_lock_of_another_git_is_waited_for_and_never_deleted() {
        let planted = three("settle-locked");
        let lock = planted.work.join(".git/index.lock");
        fs::write(&lock, "").unwrap();
        let before = Whole::of(&planted);
        let stamp = file(&planted, "a.png")["stamp"]
            .as_str()
            .unwrap()
            .to_string();
        let path = "a.png".to_string();
        let answer = git_conflict_settle(planted.vault(), path, stamp, Choice::Theirs, None);
        assert_eq!(json!(answer.unwrap())["state"], "locked");
        assert!(lock.exists());
        assert_eq!(Whole::of(&planted), before);
        // The other Git is done as soon as the first write failed at its lock.
        let ends = format!(
            "case \" $* \" in *' --index-info '*) [ -e '{lock}' ] && {{ git \"$@\"; \
             code=$?; rm '{lock}'; exit $code; }};; esac",
            lock = lock.display()
        );
        let _other = with_git(&planted, "2.50.0", &ends);
        assert_eq!(choose(&planted, "a.png", Choice::Theirs), done());
        assert!(!lock.exists(), "the first write met the lock");
    }
}
