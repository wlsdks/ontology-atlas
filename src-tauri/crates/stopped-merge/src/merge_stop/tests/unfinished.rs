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
    // Another process ends it at a moment of its own.
    let is_whole = step == "none";
    let _ending = (!is_whole).then(|| git_first_in_the_path(&work, "2.54.0", &ends));
    if act == "abort" {
        let question = json!(git_merge_abort_ask(vault.to_string()).unwrap());
        let question = question["question"].as_str().unwrap().to_string();
        let _ = git_merge_abort(vault.to_string(), question);
        if is_whole {
            return;
        }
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
    let output = another_atlas(planted, act, when, step).output().unwrap();
    let said = String::from_utf8_lossy(&output.stderr).into_owned();
    assert!(
        !output.status.success() && !said.contains("panicked"),
        "{said}"
    );
}

fn another_atlas(planted: &Planted, act: &str, when: &str, step: &str) -> Command {
    let program = std::env::current_exe().unwrap();
    another_atlas_of(Command::new(program), planted, act, when, step)
}

fn another_atlas_of(
    mut run: Command,
    planted: &Planted,
    act: &str,
    when: &str,
    step: &str,
) -> Command {
    // Without the name of the crate, as the test program lists it.
    let (_, module) = module_path!().split_once("::").unwrap();
    let test = format!("{module}::ends_in_the_middle");
    run.args([test.as_str(), "--exact", "--nocapture"]);
    run.env("ATLAS_TEST_WORK", &planted.work);
    run.env(PLANTED, format!("{}|{act}|{step}|{when}", planted.vault()));
    run
}

/// The folders of files aside.
fn asides(planted: &Planted) -> usize {
    let entries = fs::read_dir(planted.work.join(".git")).unwrap().flatten();
    let names = entries.map(|entry| entry.file_name().to_string_lossy().into_owned());
    let asides = names.filter(|name| name.starts_with("atlas-") && !is_lock(name));
    asides.count()
}

/// Each file in one. A kill while an emptied folder is removed leaves that folder, with no text in it.
fn texts_aside(planted: &Planted) -> Vec<std::path::PathBuf> {
    let git = planted.work.join(".git");
    let entries = fs::read_dir(git).unwrap().flatten();
    let asides = entries.filter(|it| it.file_name().to_string_lossy().starts_with("atlas-aside"));
    let mut folders: Vec<_> = asides.map(|it| it.path()).collect();
    let mut files = Vec::new();
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(folder).unwrap().flatten() {
            let is_folder = entry.file_type().unwrap().is_dir();
            let to = if is_folder { &mut folders } else { &mut files };
            to.push(entry.path());
        }
    }
    files
}

/// Whether Atlas's hold on the index has this name.
fn is_lock(name: &str) -> bool {
    name == "index.lock" || name.starts_with("atlas-index-lock")
}

fn is_begun(planted: &Planted) -> bool {
    let entries = fs::read_dir(planted.work.join(".git")).unwrap().flatten();
    let mut names = entries.map(|entry| entry.file_name().to_string_lossy().into_owned());
    names.any(|name| is_lock(&name))
}

/// A folder killed before it had its lock, or as it went, holds nobody off and can stay.
fn is_locked(planted: &Planted) -> bool {
    let mut entries = fs::read_dir(planted.work.join(".git")).unwrap().flatten();
    entries.any(|entry| {
        let name = entry.file_name().to_string_lossy().into_owned();
        name == "index.lock" || is_lock(&name) && entry.path().join("lock").exists()
    })
}

/// What the page asks once Atlas is there again finds the stopped merge as it was or a finished abort, and
/// an agent stages its file. `was`: before the press.
fn is_whole_at_the_next_look(planted: &Planted, was: &Whole) -> bool {
    planted.write("late.txt", "late\n");
    // At once, when the lock may stand still.
    planted.tries(&["add", "late.txt"]);
    let begun = std::time::Instant::now();
    let open = loop {
        let open = git_stopped(planted.vault());
        if let (Ok(open), false) = (&open, is_locked(planted)) {
            break json!(open);
        }
        // Git goes on without Atlas, and is let. It can take `MERGE_HEAD` away in the middle of a look.
        assert!(begun.elapsed().as_secs() < 10, "{open:?}");
    };
    held(planted);
    assert_eq!(texts_aside(planted), Vec::<std::path::PathBuf>::new());
    planted.git(&["add", "late.txt"]);
    let now = Whole::of(planted);
    assert_eq!(now.files["late.txt"].0, b"late\n");
    let is_open = now.merge_head.is_some();
    assert_eq!(is_open, open != Value::Null);
    if is_open {
        let mut texts = now.texts();
        texts.remove("late.txt");
        assert_eq!(texts, was.texts());
        let index = now.index.lines().filter(|line| !line.ends_with("late.txt"));
        assert_eq!(
            index.collect::<Vec<_>>(),
            was.index.lines().collect::<Vec<_>>()
        );
    } else {
        assert_eq!(planted.git(&["status", "--porcelain"]), "A  late.txt");
    }
    is_open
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

/// Atlas holds Git's lock of the index then, and Git has or has not done the abort.
#[test]
fn an_abort_that_ends_with_the_index_locked_is_whole_at_the_next_look() {
    for when in ["before", "after"] {
        let planted = usual("ends-locked");
        let was = Whole::of(&planted);
        atlas_ends(&planted, "abort", when, "--abort");
        assert!(is_locked(&planted), "{when}");
        let is_open = is_whole_at_the_next_look(&planted, &was);
        assert_eq!(is_open, when == "before");
    }
}

/// Killed from outside, at one moment after the other of the time it holds the lock. Over more by hand:
/// `ATLAS_KILLS=400 cargo test -p stopped-merge killed_at_any_moment -- --nocapture`.
#[test]
fn an_abort_killed_at_any_moment_is_whole_at_the_next_look() {
    killed_at_any_moment(Command::new);
}

/// As on an exFAT disk.
#[cfg(target_os = "macos")]
#[test]
fn an_abort_without_hard_links_is_done_and_whole_when_killed_at_any_moment() {
    use test_git_settings::without_hard_links;
    let program = std::env::current_exe().unwrap();
    let planted = usual("no-hard-links");
    planted.write("n.txt", "staged after\n");
    planted.git(&["add", "n.txt"]);
    let linked = planted.work.with_file_name("linked");
    let links = without_hard_links("/bin/ln".as_ref())
        .arg(planted.work.join("n.txt"))
        .arg(&linked)
        .output();
    assert!(!links.unwrap().status.success(), "a link was made");
    let atlas = another_atlas_of(
        without_hard_links(&program),
        &planted,
        "abort",
        "whole",
        "none",
    )
    .output()
    .unwrap();
    assert!(atlas.status.success(), "{atlas:?}");
    assert_eq!(planted.git(&["status", "--porcelain"]), "?? n.txt");
    assert!(!planted.work.join(".git/MERGE_HEAD").exists());
    assert!(!is_locked(&planted));

    killed_at_any_moment(|program: std::path::PathBuf| without_hard_links(&program));
}

fn killed_at_any_moment(run: impl Fn(std::path::PathBuf) -> Command) {
    let kills: u32 = std::env::var("ATLAS_KILLS").map_or(16, |it| it.parse().unwrap());
    let (mut open, mut done, mut late) = (0, 0, 0);
    for at in 0..kills {
        let planted = usual("ends-any-moment");
        let was = Whole::of(&planted);
        let run = run(std::env::current_exe().unwrap());
        let mut atlas = another_atlas_of(run, &planted, "abort", "whole", "none");
        let atlas = atlas.stdout(std::process::Stdio::null());
        let mut atlas = atlas.stderr(std::process::Stdio::null()).spawn().unwrap();
        while !is_begun(&planted) && atlas.try_wait().unwrap().is_none() {
            std::hint::spin_loop();
        }
        std::thread::sleep(std::time::Duration::from_millis(60) * at / kills);
        atlas.kill().unwrap();
        late += u32::from(atlas.wait().unwrap().success());
        if is_whole_at_the_next_look(&planted, &was) {
            open += 1;
            assert_eq!(aborted(&planted, &asked(&planted))["state"], "aborted");
        } else {
            done += 1;
        }
    }
    println!("{kills} kills: {open} merges open, {done} aborts done, {late} too late");
}
