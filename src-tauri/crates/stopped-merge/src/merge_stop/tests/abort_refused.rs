//! An abort that does not happen leaves the folder, the index and the merge as before the press.

use super::*;

/// The question waits for `paths`, and neither it nor a press with the one asked `earlier`, when
/// nothing stood in the way, changes anything.
#[track_caller]
fn assert_waits(planted: &Planted, earlier: &Value, paths: &[&str]) {
    let before = Whole::of(planted);
    assert_eq!(asked(planted), json!({"state": "waits", "paths": paths}));
    assert_eq!(aborted(planted, earlier), json!({"state": "changed"}));
    assert_eq!(Whole::of(planted), before);
}

/// The texts are those of the earlier question: only the store has no room for them any more.
#[test]
fn an_edit_that_cannot_be_held_waits() {
    let edited = [true, false].map(|is_staged| {
        let planted = usual("abort-full");
        planted.write("brought.txt", "edited\n");
        if is_staged {
            planted.git(&["add", "brought.txt"]);
        }
        let earlier = asked(&planted);
        (planted, earlier)
    });
    fill_the_store(&edited[0].0);
    for (planted, earlier) in &edited {
        assert_waits(planted, earlier, &["brought.txt"]);
    }
}

#[test]
fn an_edit_larger_than_the_store_waits() {
    let planted = usual("abort-too-large");
    let earlier = asked(&planted);
    let large = vec![b'x'; git_review::held_text::MOST_HELD + 1];
    planted.write("added.txt", large);
    assert_waits(&planted, &earlier, &["added.txt"]);
}

/// One text staged and another on disk: whichever is put away is lost.
#[test]
fn two_texts_of_one_file_wait_whoever_brought_it() {
    let planted = usual("abort-two-texts");
    let earlier = asked(&planted);
    for name in ["brought.txt", "readme.txt", "new.txt"] {
        planted.write(name, "staged\n");
        planted.git(&["add", name]);
        planted.write(name, "on disk\n");
    }
    let names = ["brought.txt", "new.txt", "readme.txt"];
    assert_waits(&planted, &earlier, &names);
    // Staged, and gone from the disk.
    planted.remove("new.txt");
    assert_waits(&planted, &earlier, &names);
}

/// Git takes a folder away with every ignored file in it when it needs the place for a file.
#[test]
fn files_in_the_way_of_what_comes_back_are_named_and_stand() {
    let sides = Sides {
        before: &[("a.txt", COMMON), ("place", "a file\n")],
        ours: &[Write("a.txt", OURS)],
        theirs: &[
            Write("a.txt", THEIRS),
            Remove("place"),
            Write("place/inside.txt", b"inside\n"),
            Write(".gitignore", b"*.log\n"),
        ],
    };
    let planted = Planted::unborn("abort-in-the-way");
    planted.write("readme.txt", "read me\n");
    for (path, text) in sides.before {
        planted.write(path, text);
    }
    planted.commit_all("common");
    planted.git(&["switch", "-qc", "side"]);
    planted.remove("place");
    make(
        &planted,
        &[Write("a.txt", THEIRS), sides.theirs[2], sides.theirs[3]],
    );
    planted.commit_all("theirs");
    planted.git(&["switch", "-q", "main"]);
    make(&planted, sides.ours);
    planted.commit_all("ours");
    assert!(!planted.tries(&["merge", "side"]));
    let earlier = asked(&planted);
    planted.write("place/trace.log", "ignored\n");
    planted.write("place/new.txt", "new\n");
    assert_waits(&planted, &earlier, &["place/new.txt", "place/trace.log"]);
    planted.remove("place/trace.log");
    planted.remove("place/new.txt");
    assert_eq!(aborted(&planted, &asked(&planted))["state"], "aborted");
    assert_as_committed(&planted);
}

/// An ignored file standing where Git needs a folder.
#[test]
fn a_file_where_a_folder_has_to_come_back_is_named_and_stands() {
    let planted = Planted::unborn("abort-file-for-folder");
    planted.write("a.txt", COMMON);
    planted.write("logs/one.txt", "one\n");
    planted.commit_all("common");
    planted.git(&["switch", "-qc", "side"]);
    planted.remove("logs/one.txt");
    planted.write("a.txt", THEIRS);
    planted.write(".gitignore", "logs\n");
    planted.commit_all("theirs");
    planted.git(&["switch", "-q", "main"]);
    planted.write("a.txt", OURS);
    planted.commit_all("ours");
    assert!(!planted.tries(&["merge", "side"]));
    let earlier = asked(&planted);
    let _ = fs::remove_dir(planted.work.join("logs"));
    planted.write("logs", "mine\n");
    assert_waits(&planted, &earlier, &["logs"]);
}

/// Everything the question compared can change before the press.
#[test]
fn a_write_between_the_question_and_the_press_stops_it() {
    type Meanwhile = fn(&Planted);
    let writes: [(&str, Meanwhile); 8] = [
        ("a conflict", |planted| planted.write("a.txt", "edited\n")),
        ("a kept file", |planted| {
            planted.write("brought.txt", "edited twice\n");
        }),
        ("a new edit", |planted| {
            planted.write("added.txt", "edited\n");
        }),
        ("a new staged file", |planted| {
            planted.write("new.txt", "new\n");
            planted.git(&["add", "new.txt"]);
        }),
        ("a staged text", |planted| {
            planted.git(&["add", "brought.txt"]);
        }),
        ("a settled conflict", |planted| {
            planted.git(&["checkout", "--theirs", "a.txt"]);
            planted.git(&["add", "a.txt"]);
        }),
        ("a deleted file", |planted| planted.remove("brought.txt")),
        ("an abort in a terminal", |planted| {
            planted.git(&["checkout", "--", "brought.txt"]);
            // Git aborts over no file whose time it has not seen, and these were copied.
            planted.git(&["status"]);
            planted.git(&["merge", "--abort"]);
        }),
    ];
    for (what, meanwhile) in writes {
        let planted = usual("abort-meanwhile");
        planted.write("brought.txt", "edited once\n");
        let question = asked(&planted);
        meanwhile(&planted);
        let before = Whole::of(&planted);
        let answer = aborted(&planted, &question);
        assert_eq!(answer, json!({"state": "changed"}), "{what}");
        assert_eq!(Whole::of(&planted), before, "{what}");
    }
}

#[test]
fn a_question_answers_for_one_state_and_a_file_nobody_named_is_not_part_of_it() {
    let planted = usual("abort-question");
    let question = asked(&planted);
    assert_eq!(asked(&planted), question);
    planted.write("other.txt", "edited\n");
    planted.write("new.txt", "new\n");
    assert_eq!(asked(&planted), question);
    assert_eq!(aborted(&planted, &question)["state"], "aborted");
    assert_eq!(text(&planted, "other.txt").as_deref(), Some("edited\n"));
    assert_eq!(text(&planted, "new.txt").as_deref(), Some("new\n"));
}

#[cfg(unix)]
mod on_unix {
    use super::*;

    /// Every kind of file an abort handles, in one merge.
    fn everything(label: &str) -> Planted {
        let sides = Sides {
            before: &[
                ("a.txt", COMMON),
                ("b.txt", COMMON),
                ("brought.txt", "old\n"),
                ("staged.txt", "old\n"),
                ("deleted.txt", "old\n"),
            ],
            ours: &[Write("a.txt", OURS), Write("b.txt", OURS)],
            theirs: &[
                Write("a.txt", THEIRS),
                Write("b.txt", THEIRS),
                Write("brought.txt", b"new\n"),
                Write("staged.txt", b"new\n"),
                Write("deleted.txt", b"new\n"),
                Write("added/one.txt", b"added\n"),
            ],
        };
        let planted = sides.stop(label);
        choose(&planted, "b.txt", Choice::Theirs);
        planted.write("b.txt", "edited again\n");
        planted.write("brought.txt", "edited\n");
        planted.write("added/one.txt", "edited too\n");
        planted.write("staged.txt", "edited and staged\n");
        planted.git(&["add", "staged.txt"]);
        planted.remove("deleted.txt");
        planted.write("mine.txt", "mine\n");
        planted.write("readme.txt", "mine too\n");
        planted.git(&["add", "mine.txt", "readme.txt"]);
        planted
    }

    const REFUSES: &str = "is_merge=; is_abort=\n\
         for argument in \"$@\"; do\n\
         [ \"$argument\" = merge ] && is_merge=1\n\
         [ \"$argument\" = --abort ] && is_abort=1\n\
         done\n\
         [ -n \"$is_merge\" ] && [ -n \"$is_abort\" ] && ";

    fn held(planted: &Planted) -> usize {
        let held = git_review::test_support::presses::git_held_texts(planted.vault());
        held.unwrap().unwrap().len()
    }

    #[test]
    fn git_refusing_after_files_were_set_aside_leaves_everything_as_it_was() {
        let planted = everything("abort-refused");
        let question = asked(&planted);
        let before = Whole::of(&planted);
        {
            let refuses = format!("{REFUSES}{{ echo 'fatal: not today' >&2; exit 128; }}");
            let _refusing = with_git(&planted, "2.54.0", &refuses);
            let answer = aborted(&planted, &question);
            let reason = "fatal: not today";
            assert_eq!(answer, json!({"state": "refused", "reason": reason}));
        }
        assert_eq!(Whole::of(&planted), before);
        assert_eq!(held(&planted), 0);
        // And nothing it left stands in the way of the next press.
        assert_eq!(asked(&planted), question);
        let answer = aborted(&planted, &question);
        assert_eq!(answer["state"], "aborted");
        assert_eq!(text(&planted, "mine.txt").as_deref(), Some("mine\n"));
        assert_eq!(text(&planted, "readme.txt").as_deref(), Some("mine too\n"));
        assert_eq!(text(&planted, "a.txt").unwrap().as_bytes(), OURS);
        assert_eq!(text(&planted, "b.txt").unwrap().as_bytes(), OURS);
        assert!(!planted.work.join("added").exists());
        assert_eq!(
            put_back(&planted, &answer),
            json!({"state": "back", "unstaged": false})
        );
        assert_eq!(text(&planted, "brought.txt").as_deref(), Some("edited\n"));
        assert_eq!(
            text(&planted, "added/one.txt").as_deref(),
            Some("edited too\n")
        );
        assert_eq!(
            text(&planted, "staged.txt").as_deref(),
            Some("edited and staged\n")
        );
        assert_eq!(text(&planted, "deleted.txt"), None);
    }

    /// Each step before the abort can fail too.
    #[test]
    fn a_step_that_fails_leaves_everything_as_it_was() {
        for step in ["restore", "update-index"] {
            let planted = everything("abort-step");
            let question = asked(&planted);
            let before = Whole::of(&planted);
            let fails =
                format!("for argument in \"$@\"; do [ \"$argument\" = {step} ] && exit 128; done");
            let _failing = with_git(&planted, "2.54.0", &fails);
            let question = question["question"].as_str().unwrap().to_string();
            assert!(
                git_merge_abort(planted.vault(), question).is_err(),
                "{step}"
            );
            assert_eq!(Whole::of(&planted), before, "{step}");
            assert_eq!(held(&planted), 0);
        }
    }

    /// Written by another program in the moment after the files were set aside.
    #[test]
    fn a_write_during_the_press_stops_it_and_stands() {
        for written in ["added/two.txt", "a.txt"] {
            let planted = everything("abort-write-during");
            let question = asked(&planted);
            let before = Whole::of(&planted);
            let writes = format!(
                "for argument in \"$@\"; do [ \"$argument\" = update-index ] && \
                 printf 'agent\\n' > '{}'; done",
                planted.work.join(written).display()
            );
            let answer = {
                let _writing = with_git(&planted, "2.54.0", &writes);
                aborted(&planted, &question)
            };
            if written == "a.txt" {
                let paths = json!(["a.txt"]);
                assert_eq!(
                    answer,
                    json!({"state": "notBack", "paths": paths, "reason": ""})
                );
                let after = Whole::of(&planted);
                assert_eq!(after.index, before.index);
                assert_eq!(after.merge_head, before.merge_head);
                let mut texts = after.texts();
                assert_eq!(
                    texts.insert("a.txt", before.files["a.txt"].0.as_slice()),
                    Some(&b"agent\n"[..])
                );
                assert_eq!(texts, before.texts());
                // The text that the agent wrote over is held.
                assert_eq!(held(&planted), 1);
            } else {
                assert_eq!(answer["state"], "aborted");
            }
            assert_eq!(text(&planted, written).as_deref(), Some("agent\n"));
        }
    }

    /// Another Git takes the lock as the abort looks at the times, and gives it back later. On a busy
    /// computer the first try alone may take longer than the wait.
    #[test]
    fn a_lock_that_another_git_holds_for_a_moment_is_waited_for() {
        let planted = everything("abort-lock-passes");
        let question = asked(&planted);
        let lock = planted.work.join(".git/index.lock");
        let seen = planted.work.with_file_name("lock-seen");
        let holds = format!(
            "case \" $* \" in *' --refresh '*) if [ -e '{seen}' ]; then rm -f '{lock}'; \
             else : > '{seen}'; : > '{lock}'; sleep 1.1; fi;; esac",
            seen = seen.display(),
            lock = lock.display()
        );
        let answer = {
            let _holding = with_git(&planted, "2.54.0", &holds);
            aborted(&planted, &question)
        };
        assert_eq!(answer["state"], "aborted");
        assert!(!lock.exists());
    }

    /// An agent stages a file of its own in the moment before Git aborts.
    #[test]
    fn a_file_staged_during_the_press_stops_it_and_stays_staged() {
        let planted = everything("abort-staged-during");
        let question = asked(&planted);
        let before = Whole::of(&planted);
        let work = planted.work.display();
        let stages = format!(
            "case \" $* \" in *' update-index '*) echo agent > '{work}/agent.txt'; \
             git \"$@\" || exit; exec git -C '{work}' add agent.txt;; esac"
        );
        let answer = {
            let _staging = with_git(&planted, "2.54.0", &stages);
            aborted(&planted, &question)
        };
        assert_eq!(answer, json!({"state": "changed"}));
        assert_eq!(text(&planted, "agent.txt").as_deref(), Some("agent\n"));
        assert_ne!(planted.git(&["ls-files", "agent.txt"]), "");
        planted.git(&["rm", "-q", "--cached", "agent.txt"]);
        planted.remove("agent.txt");
        assert_eq!(Whole::of(&planted), before);
    }

    #[test]
    fn a_lock_of_another_git_stops_the_press_and_stands() {
        let planted = everything("abort-locked");
        let question = asked(&planted);
        let lock = planted.work.join(".git/index.lock");
        fs::write(&lock, "").unwrap();
        let before = Whole::of(&planted);
        let answer = aborted(&planted, &question);
        assert_eq!(answer["state"], "locked");
        assert!(
            answer["file"]
                .as_str()
                .unwrap()
                .ends_with("/work/.git/index.lock")
        );
        assert!(lock.exists());
        assert_eq!(Whole::of(&planted), before);
    }

    /// The program that a repository names for its files runs in no press.
    #[test]
    fn a_repository_whose_filter_is_replaced_is_refused_before_anything_changes() {
        let planted = everything("abort-filter");
        let question = asked(&planted)["question"].as_str().unwrap().to_string();
        planted.git(&["config", "filter.own.clean", "touch ran; cat"]);
        planted.git(&["config", "filter.own.smudge", "touch ran; cat"]);
        planted.write(".git/info/attributes", "*.txt filter=own\n");
        let before = Whole::of(&planted);
        // A file that is taken aside and put back leaves the folder with another time.
        let folder_time = || fs::metadata(&planted.work).unwrap().modified().unwrap();
        let untouched = folder_time();
        assert!(git_merge_abort_ask(planted.vault()).is_err());
        assert!(git_merge_abort(planted.vault(), question).is_err());
        assert_eq!(folder_time(), untouched, "no file was taken aside");
        assert_eq!(Whole::of(&planted), before);
        assert!(!planted.work.join("ran").exists());
    }
}

/// Git notes in it where the branch stood, and would write over the branch it points to.
#[test]
fn an_abort_that_would_write_over_a_branch_by_its_note_changes_nothing() {
    let planted = usual("abort-noted-over");
    planted.git(&["branch", "mine", "HEAD~1"]);
    planted.git(&["symbolic-ref", "ORIG_HEAD", "refs/heads/mine"]);
    let question = asked(&planted);
    let before = Whole::of(&planted);
    let question = question["question"].as_str().unwrap().to_string();
    let refused = git_merge_abort(planted.vault(), question).unwrap_err();
    assert!(refused.contains("former-head-is-branch"), "{refused}");
    assert_eq!(Whole::of(&planted), before);
}
