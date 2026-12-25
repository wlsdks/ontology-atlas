//! Atlas ends in the middle of a press, and what the next one finds. Another process of these tests
//! presses and is killed there, so nothing of it is dropped.

use std::process::Command;

use super::*;
use git_review::test_support::presses::git_held_texts;

const PLANTED: &str = "ATLAS_TEST_ENDS_IN_A_MERGE";

/// Does nothing in an ordinary run.
#[test]
fn ends_in_the_middle() {
    let Ok(asked) = std::env::var(PLANTED) else {
        return;
    };
    let asked: Vec<&str> = asked.split('|').collect();
    let [vault, act, step, when] = asked[..] else {
        panic!("{asked:?}");
    };
    let first = match when {
        "after" => "git \"$@\";",
        // As far as Git comes with the first file.
        "half way" => "cd \"$ATLAS_TEST_WORK\" || exit; git show HEAD:a.txt > a.txt;",
        _ => "",
    };
    // A kill takes a moment. Answered before it is over, Atlas would begin to undo the press.
    let gone = "kill -9 $PPID; while kill -0 $PPID; do sleep 0.01; done 2> /dev/null";
    let ends = format!("case \" $* \" in *' {step} '*) {first} {gone}; exit 1;; esac");
    let work = std::path::PathBuf::from(vault);
    let _ending = git_first_in_the_path(&work, "2.54.0", &ends);
    if act == "abort" {
        let question = json!(git_merge_abort_ask(vault.to_string()).unwrap());
        let question = question["question"].as_str().unwrap().to_string();
        let _ = git_merge_abort(vault.to_string(), question);
    } else {
        let stopped = json!(git_stopped(vault.to_string()).unwrap());
        let files = stopped["files"].as_array().unwrap();
        let file = files.iter().find(|file| file["path"] == act).unwrap();
        let stamp = file["stamp"].as_str().unwrap().to_string();
        let path = act.to_string();
        let _ = git_conflict_settle(vault.to_string(), path, stamp, Choice::Theirs, None);
    }
    unreachable!("it was ended at {step}");
}

/// Presses `act` in another process, which ends right before or after the Git command `step`.
fn atlas_ends(planted: &Planted, act: &str, when: &str, step: &str) {
    // Without the name of the crate, as the test program lists it.
    let (_, module) = module_path!().split_once("::").unwrap();
    let test = format!("{module}::ends_in_the_middle");
    let mut run = Command::new(std::env::current_exe().unwrap());
    run.args([test.as_str(), "--exact", "--nocapture"]);
    run.env("ATLAS_TEST_WORK", &planted.work);
    run.env(PLANTED, format!("{}|{act}|{step}|{when}", planted.vault()));
    let output = run.output().unwrap();
    let said = String::from_utf8_lossy(&output.stderr).into_owned();
    assert!(
        !output.status.success() && !said.contains("panicked"),
        "{said}"
    );
}

/// The folders of files aside.
fn asides(planted: &Planted) -> usize {
    let entries = fs::read_dir(planted.work.join(".git")).unwrap().flatten();
    let names = entries.map(|entry| entry.file_name().to_string_lossy().into_owned());
    names.filter(|name| name.starts_with("atlas-")).count()
}

fn held(planted: &Planted) -> Value {
    json!(git_held_texts(planted.vault()).unwrap())
}

/// An edit on top of the merge, a settled file edited again, and the person's own staged file.
fn edited(label: &str) -> Planted {
    let planted = usual(label);
    choose(&planted, "a.txt", Choice::Theirs);
    planted.write("a.txt", "edited again\n");
    planted.write("brought.txt", "edited\n");
    planted.write("mine.txt", "mine\n");
    planted.git(&["add", "mine.txt"]);
    planted
}

/// Every file is aside, and Git was about to write the staged text.
#[test]
fn an_abort_that_ends_with_the_files_aside_is_undone_by_the_next_question() {
    let planted = edited("ends-aside");
    let before = Whole::of(&planted);
    atlas_ends(&planted, "abort", "before", "restore");
    assert_eq!(asides(&planted), 2);
    assert_eq!(text(&planted, "brought.txt"), None);
    asked(&planted);
    assert_eq!(asides(&planted), 0);
    assert_eq!(Whole::of(&planted), before);
    assert_eq!(held(&planted), json!([]));
}

/// The staged texts stand in the places, and the index has or has not let go of the person's file.
/// The merge stands, so everything goes back over them.
#[test]
fn an_abort_that_ends_before_git_did_it_is_undone_by_the_next_list() {
    for (step, is_unstaged) in [("update-index", false), ("--abort", true)] {
        let planted = edited("ends-written");
        let before = Whole::of(&planted);
        atlas_ends(&planted, "abort", "before", step);
        assert_eq!(asides(&planted), 2);
        let after = Whole::of(&planted);
        assert_eq!(after.head, before.head);
        assert_eq!(after.merge_head, before.merge_head);
        assert_eq!(after.files["mine.txt"], before.files["mine.txt"]);
        let is_staged = after.index.contains("mine.txt");
        assert_eq!(is_staged, !is_unstaged, "{step}");

        assert_eq!(held(&planted), json!([]));
        assert_eq!(asides(&planted), 0);
        assert_eq!(Whole::of(&planted).texts(), before.texts());
    }
}

/// An open conflict goes back too, and the merge is no more ready than it was.
#[test]
fn a_conflict_aside_goes_back_when_atlas_ended_in_an_abort() {
    for when in ["before", "half way"] {
        let planted = usual("ends-open");
        planted.write("a.txt", "by hand\n<<<<<<< HEAD\n");
        let before = Whole::of(&planted);
        atlas_ends(&planted, "abort", when, "--abort");
        assert_eq!(asides(&planted), 1);
        let stands = text(&planted, "a.txt");
        let is_ours = stands.is_some_and(|it| it.as_bytes() == OURS);
        assert_eq!(is_ours, when == "half way");
        assert_eq!(Whole::of(&planted).merge_head, before.merge_head);
        asked(&planted);
        assert_eq!(asides(&planted), 0);
        assert_eq!(Whole::of(&planted).texts(), before.texts());
        assert_eq!(stopped(&planted)["ready"], false);
    }
}

/// Git had aborted, and only Atlas had not come to its end.
#[test]
fn an_abort_that_ends_after_git_did_it_holds_the_edits_too() {
    let planted = edited("ends-aborted");
    atlas_ends(&planted, "abort", "after", "--abort");
    assert_eq!(asides(&planted), 2);
    assert!(!planted.work.join(".git/MERGE_HEAD").exists());
    let listed = held(&planted);
    assert_eq!(asides(&planted), 0);
    assert_eq!(text(&planted, "brought.txt").as_deref(), Some("old\n"));
    for act in listed.as_array().unwrap() {
        assert_eq!(act["act"], "abort");
        assert_eq!(
            put_back(&planted, act),
            json!({"state": "back", "unstaged": false})
        );
    }
    assert_eq!(text(&planted, "brought.txt").as_deref(), Some("edited\n"));
    assert_eq!(text(&planted, "a.txt").as_deref(), Some("edited again\n"));
    assert_eq!(text(&planted, "mine.txt").as_deref(), Some("mine\n"));
}

#[test]
fn a_settle_that_ends_with_the_file_aside_is_undone_by_the_next_read() {
    let sides = Sides {
        before: &[("a.png", "\0one")],
        ours: &[Write("a.png", b"\0ours")],
        theirs: &[Write("a.png", b"\0theirs")],
    };
    // Before the index has the side, and after it.
    for step in ["update-index", "restore"] {
        let planted = sides.stop("ends-settle");
        planted.write("a.png", b"\0by hand");
        let before = Whole::of(&planted);
        atlas_ends(&planted, "a.png", "before", step);
        assert_eq!(asides(&planted), 1);
        // Nothing stands in its place yet, so it goes back there.
        assert_eq!(held(&planted), json!([]));
        assert_eq!(asides(&planted), 0);
        assert_eq!(Whole::of(&planted).texts(), before.texts());
        assert_eq!(settled(&planted, "a.png"), Value::Null);
        let answer = choose(&planted, "a.png", Choice::Theirs);
        assert_eq!(
            put_back(&planted, &answer),
            json!({"state": "back", "unstaged": false})
        );
        assert_eq!(Whole::of(&planted).texts(), before.texts());
    }
}

/// The side stands in the place, and the edit is still aside.
#[test]
fn a_settle_that_ends_after_the_side_was_written_holds_the_edit_as_a_side() {
    let sides = Sides {
        before: &[("a.png", "\0one")],
        ours: &[Write("a.png", b"\0ours")],
        theirs: &[Write("a.png", b"\0theirs")],
    };
    let planted = sides.stop("ends-settled");
    planted.write("a.png", "by hand");
    atlas_ends(&planted, "a.png", "after", "restore");
    let listed = held(&planted);
    assert_eq!(asides(&planted), 0);
    assert_eq!(listed[0]["act"], "side");
    assert_eq!(settled(&planted, "a.png"), "theirs");
    assert_eq!(
        put_back(&planted, &listed[0]),
        json!({"state": "back", "unstaged": false})
    );
    assert_eq!(text(&planted, "a.png").as_deref(), Some("by hand"));
}

/// Whether Git had aborted decides whose text stands in the places, so without its answer nothing is
/// taken up, and the next list does.
#[test]
fn files_aside_wait_while_git_does_not_say_whether_the_merge_stands() {
    let planted = edited("ends-unanswered");
    let before = Whole::of(&planted);
    atlas_ends(&planted, "abort", "before", "--abort");
    // Written anew, so that Git is asked where the repository is again.
    let head = fs::read(planted.work.join(".git/HEAD")).unwrap();
    planted.write(".git/HEAD", head);
    {
        let programs = planted.work.with_file_name("hung");
        fs::create_dir_all(&programs).unwrap();
        test_git_settings::git_that_never_finishes(&programs, "--absolute-git-dir");
        let _hung =
            git_calls::test_git::stand_in::install(&programs, std::time::Duration::from_secs(2));
        let _ = git_held_texts(planted.vault());
        assert_eq!(asides(&planted), 2);
    }
    assert_eq!(held(&planted), json!([]));
    assert_eq!(asides(&planted), 0);
    assert_eq!(Whole::of(&planted).texts(), before.texts());
}
