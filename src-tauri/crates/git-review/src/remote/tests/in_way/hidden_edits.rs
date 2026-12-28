//! Edits of files Git was told not to look at, beside a pull that fails on the way.

use std::os::unix::fs::PermissionsExt;

use super::*;

const HIDDEN: &str = "숨긴 것.md";
const FOLDER: &str = "우리 문서";

/// `HIDDEN` has an edit under `mark`. The commits that arrive write into `FOLDER`, and `FOLDER` takes
/// no file.
fn beside_a_closed_folder(mark: &str, diverged: bool) -> Pair {
    let theirs = format!("{FOLDER}/그쪽 것.md");
    let ours = format!("{FOLDER}/a.md");
    let pair = Pair::new(
        "hidden-edit",
        &[
            (&ours, "a\n"),
            (HIDDEN, "b\n"),
            ("conf/a", "a\n"),
            ("keep", "k\n"),
        ],
    );
    pair.arrives(|other| write(other, &theirs, "theirs\n"));
    if diverged {
        pair.diverge();
    }
    pair.scratch.git(&["update-index", mark, HIDDEN]);
    write(pair.here(), HIDDEN, "mine\n");
    set_mode(&pair, 0o555);
    pair
}

fn set_mode(pair: &Pair, mode: u32) {
    let folder = pair.here().join(FOLDER);
    fs::set_permissions(folder, fs::Permissions::from_mode(mode)).unwrap();
}

fn hidden(pair: &Pair) -> String {
    fs::read_to_string(pair.here().join(HIDDEN)).unwrap()
}

/// Git gives such a merge up only after it began, and puts every tracked file back as committed.
#[test]
fn what_git_takes_away_in_a_merge_that_fails_is_back_after_the_pull() {
    for autostash in [false, true] {
        let pair = beside_a_closed_folder("--assume-unchanged", true);
        if autostash {
            pair.scratch
                .git(&["config", "branch.main.mergeOptions", "--autostash"]);
        } else {
            // A file in the place of a committed folder, and a folder in the place of a file.
            pair.ignore("conf\nkeep/\n");
            fs::remove_dir_all(pair.here().join("conf")).unwrap();
            write(pair.here(), "conf", "mine\n");
            fs::remove_file(pair.here().join("keep")).unwrap();
            write(pair.here(), "keep/깊은 곳/key", "mine\n");
        }
        fs::set_permissions(pair.here().join(HIDDEN), fs::Permissions::from_mode(0o700)).unwrap();
        let before = pair.state();
        let failed = pair.pull();
        // Or nobody could delete the folder after a test that failed.
        set_mode(&pair, 0o755);
        let failed = failed.unwrap_err();
        assert!(failed.starts_with("git-command-failed"), "{failed}");
        assert_eq!(pair.state(), before, "{autostash}");
        let meta = fs::metadata(pair.here().join(HIDDEN)).unwrap();
        assert_eq!(meta.permissions().mode() & 0o777, 0o700);
        // Git still does not show it.
        assert_eq!(
            pair.scratch.git(&["ls-files", "-v", HIDDEN]).get(..1),
            Some("h")
        );
        assert!(!has_second_names(&pair));

        // The pull that goes well changes nothing of it either.
        pair.brings(1);
        assert_eq!(hidden(&pair), "mine\n");
        assert!(!has_second_names(&pair));
    }
}

fn has_second_names(pair: &Pair) -> bool {
    let entries = fs::read_dir(pair.here().join(".git")).unwrap();
    let mut names = entries.map(|entry| entry.unwrap().file_name());
    names.any(|name| name.to_string_lossy().starts_with("atlas-"))
}

/// A lock of the Finder is on this computer's own disk alone.
#[cfg(target_os = "macos")]
const NOTHING_TAKEN: [&str; 4] = ["repository", "folder", "empty folder", "lock"];
#[cfg(not(target_os = "macos"))]
const NOTHING_TAKEN: [&str; 3] = ["repository", "folder", "empty folder"];

/// Each stands under the mark, and a link to it cannot be made.
#[test]
fn a_repository_a_folder_and_a_locked_file_under_the_mark_stop_no_pull() {
    for kind in NOTHING_TAKEN {
        let pair = beside_a_closed_folder("--assume-unchanged", true);
        let place = pair.here().join(HIDDEN);
        match kind {
            "repository" => {
                git_in(pair.here(), &["init", "-q", "-b", "main", "안의 저장소"]);
                let inside = pair.here().join("안의 저장소");
                test_git_settings::set(&inside, &test_git_settings::TESTER);
                for text in ["one", "two"] {
                    git_in(&inside, &["commit", "-q", "--allow-empty", "-m", text]);
                }
                git_in(&inside, &["checkout", "-q", "HEAD~1"]);
                pair.scratch.git(&["add", "안의 저장소"]);
                pair.scratch.git(&["commit", "-q", "-m", "inside"]);
                git_in(&inside, &["checkout", "-q", "main"]);
                let hide = ["update-index", "--assume-unchanged", "안의 저장소"];
                pair.scratch.git(&hide);
            }
            "folder" => {
                fs::remove_file(&place).unwrap();
                write(&place, "깊은 곳/key", "mine\n");
            }
            "empty folder" => {
                fs::remove_file(&place).unwrap();
                fs::create_dir(&place).unwrap();
            }
            _ => lock_in_the_finder(&pair, HIDDEN, "uchg"),
        }
        let before = pair.state();
        let failed = pair.pull();
        set_mode(&pair, 0o755);
        let after = pair.state();
        let came = pair.pull();
        if kind == "lock" {
            lock_in_the_finder(&pair, HIDDEN, "nouchg");
        }
        let failed = failed.unwrap_err();
        assert!(failed.starts_with("git-command-failed"), "{kind}: {failed}");
        // Git writes its own file where a folder held none.
        if kind != "empty folder" {
            assert_eq!(after, before, "{kind}");
        }
        assert_eq!(came.unwrap()["changedFiles"], 1, "{kind}");
        if kind == "folder" {
            let text = fs::read_to_string(place.join("깊은 곳/key"));
            assert_eq!(text.unwrap(), "mine\n");
        }
        assert!(!has_second_names(&pair), "{kind}");
    }
}

/// `HIDDEN` holds an older text in a folder that a killed press left, whose list is `names`.
fn leave_behind(pair: &Pair, folder: &str, names: Option<&str>) -> PathBuf {
    let folder = pair.here().join(".git").join(folder);
    fs::create_dir(&folder).unwrap();
    if let Some(names) = names {
        fs::write(folder.join("names"), names).unwrap();
    }
    fs::write(folder.join("0"), "older\n").unwrap();
    folder.join("0")
}

/// The texts the answer names, which must be there and have the older text.
#[track_caller]
fn names_the_older(answer: &Value, name: &str, held_by: &Path) {
    let kept = json!([{ "name": name, "heldBy": held_by.canonicalize().unwrap() }]);
    let told = &answer["kept"];
    let told = json!([{
        "name": told[0]["name"],
        "heldBy": fs::canonicalize(told[0]["heldBy"].as_str().unwrap_or_default()).unwrap_or_default(),
    }]);
    assert_eq!(told, kept, "{answer}");
    assert_eq!(answer["kept"].as_array().unwrap().len(), 1, "{answer}");
    assert_eq!(fs::read_to_string(held_by).unwrap(), "older\n");
}

#[test]
fn a_text_an_earlier_press_kept_is_told_however_the_pull_ends() {
    let names = format!("{HIDDEN}\0");
    for ending in [
        "pulled",
        "in way",
        "changed",
        "failed",
        "conflict",
        "no remote",
    ] {
        let pair = Pair::new(
            "kept",
            &[
                ("both.md", "one\n"),
                (HIDDEN, "b\n"),
                ("우리 문서/a.md", "a\n"),
            ],
        );
        pair.arrives(|other| {
            write(other, "both.md", "theirs\n");
            write(other, "새 것.md", "theirs\n");
            write(other, "우리 문서/그쪽 것.md", "theirs\n");
        });
        if ending == "conflict" {
            pair.scratch.commit("both.md", "ours\n");
        } else {
            pair.diverge();
        }
        let held_by = leave_behind(&pair, "atlas-second-names-1-0", Some(&names));
        match ending {
            "in way" => {
                pair.ignore("새 것.md\n");
                write(pair.here(), "새 것.md", "mine\n");
            }
            "changed" => write(pair.here(), "both.md", "mine\n"),
            "failed" => set_mode(&pair, 0o555),
            "no remote" => {
                pair.scratch
                    .git(&["remote", "set-url", "origin", "/nowhere/at/all"]);
            }
            _ => {}
        }
        let answer = pair.pull();
        set_mode(&pair, 0o755);
        let answer = answer.unwrap_or_else(|error| panic!("{ending}: {error}"));
        assert_eq!(answer["ok"], ending == "pulled", "{ending}: {answer}");
        names_the_older(&answer, HIDDEN, &held_by);
        let says = |field: &str| answer[field].to_string();
        match ending {
            "in way" => assert_eq!(answer["inWay"], json!(["새 것.md"])),
            "changed" => assert_eq!(answer["changed"], json!(["both.md"])),
            "failed" => assert!(says("failed").contains("git-command-failed"), "{answer}"),
            "conflict" => assert!(says("failed").contains("pull-conflict"), "{answer}"),
            "no remote" => assert!(answer["failed"].is_string(), "{answer}"),
            _ => {}
        }
    }
}

/// The number of a process comes round again.
#[test]
fn a_folder_that_a_process_of_the_same_number_left_stops_no_pull() {
    let pair = beside_a_closed_folder("--assume-unchanged", true);
    let names = format!("{HIDDEN}\0");
    let process = std::process::id();
    for at in 0..200 {
        leave_behind(
            &pair,
            &format!("atlas-second-names-{process}-{at}"),
            Some(&names),
        );
    }
    let failed = pair.pull();
    set_mode(&pair, 0o755);
    let failed = failed.unwrap();
    assert_eq!(failed["kept"].as_array().unwrap().len(), 200);
    let reason = failed["failed"].as_str().unwrap();
    assert!(reason.contains("Permission denied"), "{reason}");
    assert_eq!(hidden(&pair), "mine\n");
    // Its own is gone, and theirs are there.
    let left = fs::read_dir(pair.here().join(".git")).unwrap();
    let left = left.filter(|it| {
        it.as_ref()
            .unwrap()
            .file_name()
            .to_string_lossy()
            .starts_with("atlas-")
    });
    assert_eq!(left.count(), 200);
}

/// As when the power went before the list was on the disk.
#[test]
fn a_text_whose_list_was_lost_is_kept_and_told() {
    for names in [None, Some(""), Some("숨긴"), Some("\0\0\0\0")] {
        let pair = beside_a_closed_folder("--assume-unchanged", true);
        set_mode(&pair, 0o755);
        let held_by = leave_behind(&pair, "atlas-second-names-1-0", names);
        for _ in 0..2 {
            let answer = pair.pull().unwrap();
            assert_eq!(answer["ok"], true, "{names:?}: {answer}");
            names_the_older(&answer, "", &held_by);
            assert_eq!(held_by.with_file_name("names").exists(), names.is_some());
        }
    }
}

/// Git takes the folder away with the last file in it.
#[test]
fn a_folder_that_was_the_persons_alone_has_its_rights_again() {
    let pair = beside_a_closed_folder("--assume-unchanged", true);
    pair.ignore("keep/\n");
    fs::remove_file(pair.here().join("keep")).unwrap();
    write(pair.here(), "keep/안/key", "mine\n");
    let rights = [("keep/안/key", 0o600), ("keep/안", 0o710), ("keep", 0o700)];
    for (name, mode) in rights {
        fs::set_permissions(pair.here().join(name), fs::Permissions::from_mode(mode)).unwrap();
    }
    let failed = pair.pull();
    set_mode(&pair, 0o755);
    failed.unwrap_err();
    assert_eq!(
        fs::read_to_string(pair.here().join("keep/안/key")).unwrap(),
        "mine\n"
    );
    for (name, mode) in rights {
        let meta = fs::metadata(pair.here().join(name)).unwrap();
        assert_eq!(meta.permissions().mode() & 0o777, mode, "{name}");
    }
}

/// Git sets the edits aside, merges, and keeps them on the list where they do not fit what came.
#[test]
fn a_stash_that_is_new_after_a_pull_is_told() {
    let stashes = |pair: &Pair| pair.scratch.git(&["stash", "list", "--format=%H"]);
    for diverged in [false, true] {
        let pair = Pair::new("set-aside", &[("a.md", "a\n"), ("b.md", "b\n")]);
        pair.arrives(|other| write(other, "a.md", "theirs\n"));
        if diverged {
            pair.diverge();
        }
        pair.scratch
            .git(&["config", "branch.main.mergeOptions", "--autostash"]);
        write(pair.here(), "b.md", "older\n");
        pair.scratch.git(&["stash", "push", "-q"]);
        let older = stashes(&pair);
        write(pair.here(), "a.md", "mine\n");
        let answer = pair.pull().unwrap();
        let now = stashes(&pair);
        assert_eq!(now.lines().count(), 2, "{now}");
        assert_eq!(answer["ok"], true, "{answer}");
        assert_eq!(answer["stash"].as_str(), now.lines().next(), "{answer}");
        // The next one has nothing to add.
        pair.scratch.git(&["checkout", "-q", "HEAD", "--", "a.md"]);
        let answer = pair.pull().unwrap();
        assert_eq!(
            (answer.get("stash"), now.contains(older.trim())),
            (None, true)
        );
    }
}

/// Where the branch only moves on, too, a failed pull may leave the edits on the list, and not in the
/// folder.
#[test]
fn edits_that_were_set_aside_are_in_the_folder_or_told_after_each_failed_pull() {
    let (pair, inside) = with_seen_edits(false);
    pair.scratch
        .git(&["config", "branch.main.mergeOptions", "--autostash"]);
    set_mode(&pair, 0o555);
    let mut listed = Vec::new();
    for press in 0..3 {
        let answer = pair.pull();
        let told = match &answer {
            Ok(answer) => answer.to_string(),
            Err(error) => error.clone(),
        };
        let now = pair.scratch.git(&["stash", "list", "--format=%H"]);
        for stash in now
            .lines()
            .filter(|stash| !listed.contains(&(*stash).to_string()))
        {
            assert!(told.contains(stash), "{press}: {told}");
        }
        listed = now.lines().map(String::from).collect();
        println!("press {press}: {told}, {} stashes", listed.len());
    }
    set_mode(&pair, 0o755);
    for name in ["a.md", "z.md", &inside] {
        assert!(is_reachable(&pair, name), "{name}");
    }
    // Nothing of a failed one stops the next.
    pair.brings(3);
}

/// The other mark, and a branch that only moves on: Git fails there too, and leaves the edit alone.
#[test]
fn a_pull_that_fails_leaves_a_hidden_edit_as_it_was() {
    for (mark, diverged) in [
        ("--skip-worktree", true),
        ("--skip-worktree", false),
        ("--assume-unchanged", false),
    ] {
        let pair = beside_a_closed_folder(mark, diverged);
        let failed = pair.pull();
        set_mode(&pair, 0o755);
        let failed = failed.unwrap_err();
        assert!(failed.starts_with("git-command-failed"), "{failed}");
        assert_eq!(hidden(&pair), "mine\n", "{mark}, {diverged}");
    }
}

/// The merge stays open for the person, and Git put nothing back.
#[test]
fn a_pull_that_stops_at_a_conflict_leaves_a_hidden_edit_and_says_so_as_before() {
    let pair = Pair::new("hidden-clash", &[("both.md", "one\n"), (HIDDEN, "b\n")]);
    pair.arrives(|other| write(other, "both.md", "theirs\n"));
    pair.scratch.commit("both.md", "ours\n");
    pair.scratch
        .git(&["update-index", "--assume-unchanged", HIDDEN]);
    write(pair.here(), HIDDEN, "mine\n");
    let stopped = pair.pull().unwrap_err();
    assert!(stopped.starts_with("pull-conflict"), "{stopped}");
    assert_eq!(hidden(&pair), "mine\n");
    assert!(!has_second_names(&pair));
}

/// `a.md`, `z.md` and a file in `FOLDER` have an edit, and what arrives writes into `FOLDER`.
fn with_seen_edits(diverged: bool) -> (Pair, String) {
    let inside = format!("{FOLDER}/b.md");
    let seeded = [
        ("a.md", "a\n"),
        ("z.md", "z\n"),
        (&*inside, "b\n"),
        ("shut.md", "s\n"),
    ];
    let pair = Pair::new("seen-edit", &seeded);
    pair.arrives(|other| {
        write(other, "c.md", "theirs\n");
        write(other, "shut.md", "theirs\n");
        write(other, &format!("{FOLDER}/그쪽 것.md"), "theirs\n");
    });
    if diverged {
        pair.diverge();
    }
    for name in ["a.md", "z.md", &inside] {
        write(pair.here(), name, &format!("mine in {name}\n"));
    }
    (pair, inside)
}

/// As the Finder locks a file, or opens it again. Of macOS alone.
fn lock_in_the_finder(pair: &Pair, name: &str, flag: &str) {
    let mut chflags = std::process::Command::new("/usr/bin/chflags");
    let run = chflags.arg(flag).arg(pair.here().join(name)).status();
    assert!(run.unwrap().success());
}

/// Whether the edit of `name` is at its place or in a stash of the list.
fn is_reachable(pair: &Pair, name: &str) -> bool {
    let mine = format!("mine in {name}\n");
    let list = pair.scratch.git(&["stash", "list", "--format=%H"]);
    fs::read_to_string(pair.here().join(name)).is_ok_and(|text| text == mine)
        || list.lines().any(|stash| {
            pair.scratch
                .git(&["show", &format!("{stash}:{name}")])
                .trim()
                == mine.trim()
        })
}

/// Git's own way back writes the last commit's text over each edit until it comes to a file it cannot
/// replace.
#[test]
fn edits_that_git_does_not_bring_back_are_on_the_list_of_stashes() {
    for is_folder in [true, false] {
        let (pair, inside) = with_seen_edits(true);
        if is_folder {
            set_mode(&pair, 0o555);
        } else {
            #[cfg(not(target_os = "macos"))]
            continue;
            #[cfg(target_os = "macos")]
            for name in ["shut.md", &inside] {
                lock_in_the_finder(&pair, name, "uchg");
            }
        }
        let failed = pair.pull();
        set_mode(&pair, 0o755);
        #[cfg(target_os = "macos")]
        if !is_folder {
            for name in ["shut.md", &inside] {
                lock_in_the_finder(&pair, name, "nouchg");
            }
        }
        let failed = failed.unwrap_err();
        let stash = pair.scratch.git(&["stash", "list", "--format=%H"]);
        assert_eq!(failed, format!("pull-edits-in-stash: {}", stash.trim()));
        for name in ["a.md", "z.md", &inside] {
            assert!(is_reachable(&pair, name), "{is_folder}: {name}");
        }
    }
}

/// Git refuses such a merge only after it began, and its way back costs what is on disk alone.
#[test]
fn a_merge_that_git_would_refuse_over_changes_is_not_begun() {
    for is_staged in [true, false] {
        let (pair, _) = with_seen_edits(true);
        if is_staged {
            pair.scratch.git(&["add", "a.md"]);
            write(pair.here(), "a.md", "mine on disk alone\n");
        } else {
            write(pair.here(), "shut.md", "mine\n");
        }
        set_mode(&pair, 0o555);
        let before = pair.state();
        let answer = pair.pull();
        set_mode(&pair, 0o755);
        let named = if is_staged { "a.md" } else { "shut.md" };
        assert_eq!(answer, Ok(json!({ "ok": false, "changed": [named] })));
        assert_eq!(pair.state(), before);
    }
}

/// Git merges beside each of these, so that one is open says nothing of the merge.
#[test]
fn an_edit_is_back_also_where_another_act_was_unfinished() {
    for (file, text) in [
        ("REVERT_HEAD", "HEAD"),
        ("BISECT_LOG", "git bisect start\n"),
        ("rebase-apply/applying", ""),
        ("sequencer/todo", "revert HEAD a\nrevert HEAD b\n"),
    ] {
        let pair = beside_a_closed_folder("--assume-unchanged", true);
        let head = pair.scratch.git(&["rev-parse", "HEAD"]);
        write(
            &pair.here().join(".git"),
            file,
            &text.replace("HEAD", head.trim()),
        );
        let failed = pair.pull();
        set_mode(&pair, 0o755);
        assert_eq!(hidden(&pair), "mine\n", "{file}: {failed:?}");
        assert!(!has_second_names(&pair), "{file}");
    }
}

/// Two loops of `git status`, each of which takes the index for a moment, beside 60 failing pulls with
/// something staged and 60 without.
#[test]
#[ignore = "it takes minutes"]
fn no_edit_is_lost_beside_loops_of_git_status() {
    for is_staged in [true, false] {
        let mut answers = std::collections::BTreeMap::new();
        for run in 0..60 {
            let (pair, inside) = with_seen_edits(true);
            if is_staged {
                pair.scratch.git(&["add", "z.md"]);
            }
            // Only the lock is in Git's way back here.
            pair.scratch.git(&["checkout", "-q", "--", &inside]);
            set_mode(&pair, 0o555);
            let is_over = std::sync::atomic::AtomicBool::new(false);
            let answer = std::thread::scope(|scope| {
                for _ in 0..2 {
                    scope.spawn(|| {
                        while !is_over.load(std::sync::atomic::Ordering::Relaxed) {
                            git_in(pair.here(), &["status", "--short"]);
                        }
                    });
                }
                let answer = pair.pull();
                is_over.store(true, std::sync::atomic::Ordering::Relaxed);
                answer
            });
            set_mode(&pair, 0o755);
            for name in ["a.md", "z.md"] {
                assert!(
                    is_reachable(&pair, name),
                    "{is_staged}, {run}: {name}, {answer:?}"
                );
            }
            let answer = match answer {
                Ok(answer) => answer.to_string(),
                Err(error) => error.split(':').next().unwrap_or_default().to_string(),
            };
            *answers.entry(answer).or_insert(0) += 1;
        }
        eprintln!("60 pulls, staged {is_staged}: {answers:?}");
    }
}

/// Beside a filter that only the repository names, no commit of the edits may be made. The answer speaks
/// of the stashes only where one is there.
#[test]
fn a_pull_that_could_not_hold_the_edits_names_no_stash() {
    let inside = format!("{FOLDER}/b.md");
    let seeded = [
        ("a.md", "a\n"),
        (".gitattributes", "*.x filter=own\n"),
        (&*inside, "b\n"),
    ];
    let pair = Pair::new("seen-edit-filter", &seeded);
    pair.arrives(|other| write(other, &format!("{FOLDER}/그쪽 것.md"), "theirs\n"));
    pair.diverge();
    pair.scratch.git(&["config", "filter.own.clean", "cat"]);
    write(pair.here(), "a.md", "mine\n");
    write(pair.here(), &inside, "mine\n");
    set_mode(&pair, 0o555);
    let failed = pair.pull();
    set_mode(&pair, 0o755);
    let failed = failed.unwrap_err();
    let list = pair.scratch.git(&["stash", "list", "--format=%H"]);
    let is_named = failed.starts_with("pull-edits-in-stash");
    assert_eq!(is_named, !list.trim().is_empty(), "{failed}");
}

/// Measured by hand: `ATLAS_FILES=5000 cargo test -p git-review how_long_a_pull -- --ignored --nocapture`.
#[test]
#[ignore = "it measures"]
fn how_long_a_pull_beside_edits_takes() {
    let files = std::env::var("ATLAS_FILES").unwrap().parse().unwrap();
    let name = |at: usize| format!("files {}/{at}.md", at % 100);
    let mut took = Vec::new();
    for run in 0..5 {
        let pair = Pair::new("long-pull", &[("a.md", "a\n")]);
        for at in 0..files {
            write(pair.here(), &name(at), &format!("one {at}\n").repeat(200));
        }
        pair.scratch.git(&["add", "."]);
        pair.scratch.git(&["commit", "-q", "-m", "files"]);
        pair.arrives(|other| write(other, "c.md", "theirs\n"));
        for at in 0..files {
            write(
                pair.here(),
                &name(at),
                &format!("two {at} {run}\n").repeat(200),
            );
        }
        let begun = std::time::Instant::now();
        pair.pull().unwrap();
        took.push(begun.elapsed().as_millis());
    }
    took.sort_unstable();
    eprintln!("a pull beside {files} edited files, in ms: {took:?}");
}
