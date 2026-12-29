//! An abort that names what goes, keeps what is the person's, and holds an edit on top of the merge.

use super::*;

fn kept_and_conflicted(question: &Value) -> (Value, Value) {
    assert_eq!(question["state"], "asks", "{question}");
    (question["kept"].clone(), question["conflicted"].clone())
}

#[test]
fn a_merge_nobody_touched_goes_with_its_conflicts_named_alone() {
    let planted = usual("abort-plain");
    let question = asked(&planted);
    assert_eq!(
        kept_and_conflicted(&question),
        (json!([]), json!(["a.txt"]))
    );
    let answer = aborted(&planted, &question);
    assert_eq!(
        answer,
        json!({"state": "aborted", "putBack": null, "kept": []})
    );
    assert_as_committed(&planted);
}

/// Saved again with the same text, or copied with the folder: Git itself refuses to abort over that.
#[test]
fn a_file_only_touched_is_no_edit_and_stops_nothing() {
    let planted = usual("abort-touched");
    let brought = fs::File::options()
        .write(true)
        .open(planted.work.join("brought.txt"));
    let long_ago = SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(1_000_000_000);
    brought.unwrap().set_modified(long_ago).unwrap();
    let question = asked(&planted);
    assert_eq!(kept_and_conflicted(&question).0, json!([]));
    assert_eq!(aborted(&planted, &question)["state"], "aborted");
    assert_as_committed(&planted);
}

/// The three texts of a person who worked on while the merge stood.
#[test]
fn work_that_is_not_the_merges_stands_on_disk_after_it() {
    let planted = usual("abort-own-work");
    planted.write("new.txt", "new\n");
    planted.write("folder/new.txt", "new too\n");
    planted.git(&["add", "new.txt", "folder/new.txt"]);
    planted.write("readme.txt", "staged edit\n");
    planted.git(&["add", "readme.txt"]);
    planted.write("other.txt", "edit\n");
    let before = Whole::of(&planted);
    let question = asked(&planted);
    assert_eq!(
        kept_and_conflicted(&question),
        (json!([]), json!(["a.txt"]))
    );
    assert_eq!(Whole::of(&planted), before);
    assert_eq!(aborted(&planted, &question)["state"], "aborted");
    let after = Whole::of(&planted);
    for name in ["new.txt", "folder/new.txt", "readme.txt", "other.txt"] {
        assert_eq!(after.files[name], before.files[name], "{name}");
    }
    assert_eq!(text(&planted, "a.txt").unwrap().as_bytes(), OURS);
    assert_eq!(text(&planted, "brought.txt").as_deref(), Some("old\n"));
    assert_eq!(text(&planted, "added.txt"), None);
    assert_eq!(after.head, before.head);
    assert_eq!(after.merge_head, None);
}

/// On a disk that takes both names for one, the last commit's name comes back and an edit stays held.
#[test]
fn a_file_the_merge_renamed_in_letter_case_alone_has_its_name_back() {
    for is_edited in [false, true] {
        let planted = Planted::unborn("abort-letter-case");
        planted.write("a.txt", COMMON);
        planted.write("Name.txt", "the same\n");
        planted.commit_all("common");
        planted.git(&["switch", "-qc", "side"]);
        planted.git(&["mv", "Name.txt", "name.txt"]);
        planted.write("a.txt", THEIRS);
        planted.commit_all("theirs");
        planted.git(&["switch", "-q", "main"]);
        planted.write("a.txt", OURS);
        planted.commit_all("ours");
        assert!(!planted.tries(&["merge", "side"]));
        let names =
            |planted: &Planted| -> Vec<String> { Whole::of(planted).files.into_keys().collect() };
        assert_eq!(names(&planted), ["a.txt", "name.txt"]);
        if is_edited {
            planted.write("name.txt", "edited\n");
        }
        let question = asked(&planted);
        let answer = aborted(&planted, &question);
        assert_eq!(answer["state"], "aborted", "{question} {answer}");
        assert_eq!(
            names(&planted),
            ["Name.txt", "a.txt"],
            "{question} {answer}"
        );
        assert_eq!(text(&planted, "Name.txt").as_deref(), Some("the same\n"));
        assert_as_committed(&planted);
        assert_eq!(answer["putBack"].is_u64(), is_edited, "{question}");
        if is_edited {
            // Where both names are one file, the last commit's stands and the edit can be copied.
            let is_one_file = planted.work.join("NAME.TXT").exists();
            let back = put_back(&planted, &answer);
            let state = if is_one_file { "changedSince" } else { "back" };
            assert_eq!(back["state"], state);
            assert!(!is_one_file || back["canCopy"] == true);
            assert_eq!(text(&planted, "Name.txt").as_deref(), Some("the same\n"));
        }
    }
}

/// Staged as a name alone (`git add -N`), staged as gone, and staged as a move.
#[test]
fn other_ways_to_stage_ones_own_work_lose_nothing_either() {
    let planted = usual("abort-own-ways");
    planted.write("named.txt", "named\n");
    planted.git(&["add", "-N", "named.txt"]);
    planted.git(&["rm", "-q", "--cached", "other.txt"]);
    planted.git(&["mv", "readme.txt", "moved.txt"]);
    let before = Whole::of(&planted);
    let question = asked(&planted);
    assert_eq!(kept_and_conflicted(&question).0, json!([]));
    assert_eq!(aborted(&planted, &question)["state"], "aborted");
    let after = Whole::of(&planted);
    for name in ["named.txt", "other.txt", "moved.txt"] {
        assert_eq!(after.files[name], before.files[name], "{name}");
    }
    assert!(!after.files.contains_key("readme.txt"));
}

#[test]
fn files_the_merge_does_not_touch_keep_every_byte_and_time() {
    let sides = Sides {
        before: &[("a.txt", COMMON), (".gitignore", "*.log\nbuild/\n")],
        ours: &[Write("a.txt", OURS)],
        theirs: &[Write("a.txt", THEIRS), Write("added/one.txt", b"added\n")],
    };
    let planted = sides.commit("abort-untouched");
    planted.write("new.txt", "new\n");
    planted.write("trace.log", "ignored\n");
    planted.write("build/out/program", "ignored too\n");
    planted.write("added/mine.log", "beside a file of the merge\n");
    assert!(!planted.tries(&["merge", "side"]));
    let before = Whole::of(&planted);
    let answer = aborted(&planted, &asked(&planted));
    assert_eq!(answer["state"], "aborted");
    let after = Whole::of(&planted);
    for name in [
        "new.txt",
        "trace.log",
        "build/out/program",
        "added/mine.log",
        ".gitignore",
    ] {
        assert_eq!(after.files[name], before.files[name], "{name}");
    }
    assert_eq!(after.files.len(), 7);
}

#[test]
fn a_conflict_settled_and_edited_again_is_named_and_goes() {
    for choice in [Choice::Ours, Choice::Theirs] {
        let planted = usual("abort-edited-again");
        choose(&planted, "a.txt", choice);
        planted.write("a.txt", "edited again\n");
        let question = asked(&planted);
        assert_eq!(
            kept_and_conflicted(&question),
            (json!([]), json!(["a.txt"]))
        );
        let answer = aborted(&planted, &question);
        assert_eq!(
            answer,
            json!({"state": "aborted", "putBack": null, "kept": []})
        );
        assert_as_committed(&planted);
    }
}

/// Settled as the last commit has it, it loses nothing and is not named.
#[test]
fn a_conflict_settled_as_ours_is_not_named() {
    let planted = usual("abort-settled-ours");
    choose(&planted, "a.txt", Choice::Ours);
    let question = asked(&planted);
    assert_eq!(kept_and_conflicted(&question), (json!([]), json!([])));
    assert_eq!(aborted(&planted, &question)["state"], "aborted");
    assert_as_committed(&planted);
}

#[test]
fn a_deleted_conflict_with_a_new_file_in_its_place_is_named_and_goes() {
    let sides = Sides {
        before: &[("a.txt", COMMON)],
        ours: &[Write("a.txt", OURS)],
        theirs: &[Remove("a.txt")],
    };
    let planted = sides.stop("abort-deleted");
    choose(&planted, "a.txt", Choice::Delete);
    planted.write("a.txt", "written since\n");
    let question = asked(&planted);
    assert_eq!(kept_and_conflicted(&question).1, json!(["a.txt"]));
    assert_eq!(aborted(&planted, &question)["state"], "aborted");
    assert_as_committed(&planted);
}

#[test]
fn a_file_our_side_renamed_and_theirs_edited_leaves_nothing_behind() {
    let sides = Sides {
        before: &[("old.txt", COMMON), ("a.txt", COMMON)],
        ours: &[Move("old.txt", "folder/new.txt"), Write("a.txt", OURS)],
        theirs: &[
            Write("old.txt", b"one\ntwo\nthree\ntheir line\n"),
            Write("a.txt", THEIRS),
        ],
    };
    let planted = sides.stop("abort-renamed");
    assert!(
        text(&planted, "folder/new.txt")
            .unwrap()
            .contains("their line")
    );
    let question = asked(&planted);
    assert_eq!(
        kept_and_conflicted(&question),
        (json!([]), json!(["a.txt"]))
    );
    assert_eq!(aborted(&planted, &question)["state"], "aborted");
    assert_as_committed(&planted);
}

/// An edit on top of what the merge brought: of a file that both have, and of a new one.
#[test]
fn an_edit_of_a_brought_file_is_named_held_and_comes_back_whole() {
    for is_staged in [true, false] {
        for name in ["brought.txt", "added.txt"] {
            let planted = usual("abort-edited");
            let edited = "new\r\nand edited here\n";
            planted.write(name, edited);
            if is_staged {
                planted.git(&["add", name]);
            }
            let question = asked(&planted);
            let named = (json!([name]), json!(["a.txt"]));
            assert_eq!(kept_and_conflicted(&question), named, "{is_staged}");
            let answer = aborted(&planted, &question);
            assert_eq!(answer["state"], "aborted", "{name} {is_staged}");
            assert_eq!(answer["kept"], json!([name]));
            assert_as_committed(&planted);
            assert_eq!(
                put_back(&planted, &answer),
                json!({"state": "back", "unstaged": false})
            );
            assert_eq!(text(&planted, name).as_deref(), Some(edited));
        }
    }
}

/// The person deleted what the merge brought, or put a file where the merge took one away.
#[test]
fn a_brought_file_deleted_and_a_new_one_in_a_deleted_place_come_back_as_they_stood() {
    let sides = Sides {
        before: &[
            ("a.txt", COMMON),
            ("brought.txt", "old\n"),
            ("gone.txt", "gone\n"),
        ],
        ours: &[Write("a.txt", OURS)],
        theirs: &[
            Write("a.txt", THEIRS),
            Write("brought.txt", b"new\n"),
            Remove("gone.txt"),
        ],
    };
    let planted = sides.stop("abort-deleted-edits");
    planted.remove("brought.txt");
    planted.write("gone.txt", "mine\n");
    let question = asked(&planted);
    assert_eq!(
        kept_and_conflicted(&question).0,
        json!(["brought.txt", "gone.txt"])
    );
    let answer = aborted(&planted, &question);
    assert_as_committed(&planted);
    assert_eq!(
        put_back(&planted, &answer),
        json!({"state": "back", "unstaged": false})
    );
    assert_eq!(text(&planted, "brought.txt"), None);
    assert_eq!(text(&planted, "gone.txt").as_deref(), Some("mine\n"));
}

/// Git writes over a file it was told to ignore without a word.
#[test]
fn an_ignored_file_in_a_deleted_place_is_held_too() {
    let sides = Sides {
        before: &[("a.txt", COMMON), ("made.log", "old\n")],
        ours: &[Write("a.txt", OURS)],
        theirs: &[
            Write("a.txt", THEIRS),
            Remove("made.log"),
            Write(".gitignore", b"*.log\n"),
        ],
    };
    let planted = sides.stop("abort-ignored-place");
    planted.write("made.log", "mine\n");
    let question = asked(&planted);
    assert_eq!(kept_and_conflicted(&question).0, json!(["made.log"]));
    let answer = aborted(&planted, &question);
    assert_eq!(text(&planted, "made.log").as_deref(), Some("old\n"));
    assert_eq!(
        put_back(&planted, &answer),
        json!({"state": "back", "unstaged": false})
    );
    assert_eq!(text(&planted, "made.log").as_deref(), Some("mine\n"));
}

/// An edit that Git was told not to look at is one all the same.
#[test]
fn an_edit_git_does_not_look_at_is_held() {
    let planted = usual("abort-unseen");
    planted.git(&["update-index", "--assume-unchanged", "brought.txt"]);
    planted.write("brought.txt", "unseen edit\n");
    let question = asked(&planted);
    assert_eq!(kept_and_conflicted(&question).0, json!(["brought.txt"]));
    let answer = aborted(&planted, &question);
    assert_eq!(answer["state"], "aborted");
    assert_eq!(text(&planted, "brought.txt").as_deref(), Some("old\n"));
    assert_eq!(
        put_back(&planted, &answer),
        json!({"state": "back", "unstaged": false})
    );
    assert_eq!(
        text(&planted, "brought.txt").as_deref(),
        Some("unseen edit\n")
    );
}

/// Work that Git itself put aside when the merge began comes back with the abort, and Put back
/// writes over none of it.
#[test]
fn unsaved_work_from_before_the_merge_comes_back() {
    let sides = Sides {
        before: &[("a.txt", COMMON), ("other.txt", "other\n")],
        ours: &[Write("a.txt", OURS)],
        theirs: &[Write("a.txt", THEIRS)],
    };
    let planted = sides.commit("abort-autostash");
    planted.write("other.txt", "from before\n");
    assert!(!planted.tries(&["merge", "--autostash", "side"]));
    assert_eq!(text(&planted, "other.txt").as_deref(), Some("other\n"));
    assert_eq!(aborted(&planted, &asked(&planted))["state"], "aborted");
    assert_eq!(
        text(&planted, "other.txt").as_deref(),
        Some("from before\n")
    );
    assert_eq!(text(&planted, "a.txt").unwrap().as_bytes(), OURS);
}

/// The commit another repository stands at is that repository's own.
#[test]
fn the_folder_of_another_repository_is_left_as_it_is() {
    let planted = Planted::new("abort-nested", &[("a.txt", COMMON)]);
    let folder = planted.nested("lib");
    planted.commit_all("with another repository");
    planted.git(&["switch", "-qc", "side"]);
    planted.write("a.txt", THEIRS);
    planted.commit_all("theirs");
    planted.git(&["switch", "-q", "main"]);
    planted.write("a.txt", OURS);
    planted.commit_all("ours");
    assert!(!planted.tries(&["merge", "side"]));
    fs::write(folder.join("inner.txt"), "two\n").unwrap();
    planted.commit_in(&folder);
    let at = planted.git_in(&folder, &["rev-parse", "HEAD"]);
    planted.git(&["add", "lib"]);
    assert_eq!(aborted(&planted, &asked(&planted))["state"], "aborted");
    assert_eq!(planted.git_in(&folder, &["rev-parse", "HEAD"]), at);
    assert_eq!(
        fs::read_to_string(folder.join("inner.txt")).unwrap(),
        "two\n"
    );
}

/// The held text of a withheld file goes nowhere but back to its place.
#[test]
fn a_secret_file_is_held_and_its_text_is_in_no_answer() {
    let sides = Sides {
        before: &[("a.txt", COMMON), (".env", "TOKEN=old\n")],
        ours: &[Write("a.txt", OURS)],
        theirs: &[Write("a.txt", THEIRS), Write(".env", b"TOKEN=new\n")],
    };
    let planted = sides.stop("abort-secret");
    planted.write(".env", "TOKEN=mine\n");
    let answer = aborted(&planted, &asked(&planted));
    assert_eq!(answer["kept"], json!([".env"]));
    let held = json!(git_review::test_support::presses::git_held_texts(planted.vault()).unwrap());
    assert!(!held.to_string().contains("TOKEN"), "{held}");
    let number = u32::try_from(answer["putBack"].as_u64().unwrap()).unwrap();
    let copied = git_review::held_text::git_held_text(planted.vault(), number);
    assert_eq!(copied, Ok(None));
    assert_eq!(
        put_back(&planted, &answer),
        json!({"state": "back", "unstaged": false})
    );
    assert_eq!(text(&planted, ".env").as_deref(), Some("TOKEN=mine\n"));
}

#[cfg(unix)]
#[test]
fn an_edited_permission_is_held_and_comes_back() {
    use std::os::unix::fs::PermissionsExt;
    let planted = usual("abort-mode");
    let brought = planted.work.join("brought.txt");
    fs::set_permissions(&brought, fs::Permissions::from_mode(0o755)).unwrap();
    let question = asked(&planted);
    assert_eq!(kept_and_conflicted(&question).0, json!(["brought.txt"]));
    let answer = aborted(&planted, &question);
    assert_as_committed(&planted);
    assert!(!can_run(&brought));
    assert_eq!(
        put_back(&planted, &answer),
        json!({"state": "back", "unstaged": false})
    );
    assert_eq!(text(&planted, "brought.txt").as_deref(), Some("new\n"));
    assert!(can_run(&brought));
}

/// Git is ended at its limit. What it came to is asked of the repository: an abort that is done is
/// done, and before that everything goes back.
#[cfg(unix)]
#[test]
fn an_abort_git_never_ends_is_done_or_undone() {
    for is_done in [true, false] {
        let planted = usual("abort-unending");
        planted.write("brought.txt", "edited\n");
        let question = asked(&planted);
        let before = Whole::of(&planted);
        let first = if is_done { "git \"$@\";" } else { "" };
        let hangs = format!("case \" $* \" in *' --abort '*) {first} exec sleep 60;; esac");
        let _git = with_git(&planted, "2.54.0", &hangs);
        let folder = planted.work.with_file_name("programs");
        let _short =
            git_calls::test_git::stand_in::install(&folder, std::time::Duration::from_secs(5));
        let question = question["question"].as_str().unwrap().to_string();
        let answer = git_merge_abort(planted.vault(), question);
        if is_done {
            assert_eq!(json!(answer.unwrap())["state"], "aborted");
            assert_as_committed(&planted);
        } else {
            let error = answer.unwrap_err();
            assert!(error.starts_with("git-timeout:"), "{error}");
            assert_eq!(Whole::of(&planted), before);
        }
    }
}

/// As Git starts, after the last look: it would delete the new file and write over the others.
#[cfg(unix)]
#[test]
fn what_another_program_stages_as_git_starts_stays() {
    for name in ["late.txt", "other.txt", "brought.txt"] {
        let planted = usual("abort-staged-late");
        let question = asked(&planted);
        let work = planted.work.display();
        let stages = format!(
            "case \" $* \" in *' --abort '*) (unset GIT_INDEX_FILE; cd '{work}'\n\
             printf 'late\\n' > {name}; git add {name}) > /dev/null 2>&1;; esac"
        );
        let answer = {
            let _git = with_git(&planted, "2.54.0", &stages);
            aborted(&planted, &question)
        };
        assert_eq!(text(&planted, name).as_deref(), Some("late\n"), "{answer}");
        assert!(!planted.work.join(".git/index.lock").exists());
        // Git goes back over no text that differs from the merge's.
        let is_refused = answer["state"] != "aborted";
        assert_eq!(is_refused, name == "brought.txt", "{answer}");
    }
}
