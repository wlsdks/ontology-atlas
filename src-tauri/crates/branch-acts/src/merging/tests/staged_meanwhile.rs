//! Work that is staged beside a merge which comes to nothing: before the press, between the look and Git,
//! or while a hook runs. None of it is deleted, and "all is as it was" is said only where it is.

use std::os::unix::fs::PermissionsExt;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use super::hooks::hook;
use super::*;

const LATE: &str = "late\n";

/// The folder gets a new file. `has_own`: this side has a commit of its own, so that a merge commit is due.
fn into_folder(label: &str, has_own: bool) -> Planted {
    let repo = Planted::new(
        label,
        &[
            ("b.md", "b\n"),
            ("d.md", "d\n"),
            ("문서/a.md", "a\n"),
            (".gitignore", ".env\n"),
        ],
    );
    repo.branch_with(FEATURE, &[("문서/그쪽 것.md", "theirs\n"), ("c.md", "c\n")]);
    if has_own {
        repo.commit(&[("e.md", "e\n")]);
    }
    repo
}

fn close(repo: &Planted, mode: u32) {
    let folder = repo.work.join("문서");
    fs::set_permissions(folder, fs::Permissions::from_mode(mode)).unwrap();
}

fn status(repo: &Planted) -> String {
    repo.git(&["-c", "core.quotePath=false", "status", "--short"])
}

fn is_open(repo: &Planted) -> bool {
    repo.work.join(".git/MERGE_HEAD").exists()
}

fn in_folder(repo: &Planted, body: &str) -> String {
    format!("(cd '{}'; {body}) > /dev/null 2>&1", repo.work.display())
}

/// Git moves such a branch on beside staged work, and may give up for reasons of its own.
#[test]
fn what_is_staged_stays_where_a_branch_does_not_move_on() {
    for how in ["closed", "locked for a moment", "ended", "ends early"] {
        let repo = into_folder("merge-staged", false);
        repo.write("b.md", "mine\n");
        repo.write("새 것.md", "new\n");
        repo.git(&["add", "b.md", "새 것.md"]);
        repo.write("안 올린 것.md", "loose\n");
        let before = (repo.everything(), status(&repo));
        let lock = repo.work.join(".git/index.lock").display().to_string();
        let body = match how {
            "closed" => ":".into(),
            "ended" => "kill -TERM $$".into(),
            "ends early" => "exit 1".into(),
            _ => format!(": > '{lock}'; git \"$@\"; said=$?; rm -f '{lock}'; exit $said"),
        };
        if how == "closed" {
            close(&repo, 0o555);
        }
        let went = repo.beside(AT_THE_MERGE, &body, || merge(&repo, AtConflict::Refuse));
        close(&repo, 0o755);
        let Became::Done(BranchMerged::GivenUp { left, changed, .. }) = &went else {
            panic!("{how}: {went:?}");
        };
        assert_eq!(changed, &names(&[]), "{how}: {went:?}");
        if how == "closed" {
            assert_eq!(left, &names(&["c.md"]), "{went:?}");
            fs::remove_file(repo.work.join("c.md")).unwrap();
        } else {
            assert_eq!(left, &names(&[]), "{how}: {went:?}");
        }
        assert_eq!(
            (repo.everything(), status(&repo)),
            before,
            "{how}: {went:?}"
        );
    }
}

/// Another program works on between the look and Git, which merges nothing then.
#[test]
fn what_is_staged_after_the_look_stays() {
    for (body, name, text) in [
        (
            "printf 'late\\n' > late.md; git add late.md",
            "late.md",
            LATE,
        ),
        ("git add loose.md", "loose.md", "loose\n"),
        ("printf 'late\\n' > b.md; git add b.md", "b.md", LATE),
    ] {
        for is_closed in [false, true] {
            let repo = into_folder("merge-staged-late", true);
            repo.write("b.md", "mine\n");
            repo.write("loose.md", "loose\n");
            if is_closed {
                close(&repo, 0o555);
            }
            let body = in_folder(&repo, body);
            let went = repo.beside(AT_THE_MERGE, &body, || merge(&repo, AtConflict::Refuse));
            close(&repo, 0o755);
            assert_eq!(repo.text(name), text, "{went:?}");
            assert_eq!(
                repo.git(&["show", &format!(":{name}")]),
                text.trim(),
                "{went:?}"
            );
            assert!(!is_open(&repo), "{went:?}");
            match &went {
                Became::Done(BranchMerged::GivenUp { left, changed, .. }) => {
                    assert_eq!((left, changed), (&names(&[]), &names(&[name])));
                }
                Became::Done(BranchMerged::OnlyStashed { stash, .. }) => {
                    assert_eq!(repo.git(&["show", &format!("{stash}:b.md")]), "mine");
                }
                _ => panic!("{went:?}"),
            }
        }
    }
}

/// Ends the merge from its hook, once `body` ran there: as the person does, or as a Git that dies.
fn ended_in_a_hook(repo: &Planted, body: &str, is_by_person: bool) -> Ended {
    let ready = repo.dir.join("ready");
    let end = if is_by_person {
        format!(": > '{}'; sleep 20", ready.display())
    } else {
        "kill -9 $PPID".to_string()
    };
    let body = in_folder(repo, &format!("unset GIT_INDEX_FILE GIT_DIR; {body}"));
    hook(repo, "pre-merge-commit", &format!("{body}; {end}"));
    let is_over = AtomicBool::new(false);
    std::thread::scope(|scope| {
        scope.spawn(|| {
            while !is_over.load(Ordering::Relaxed) {
                if ready.exists() {
                    git_calls::test_git::stop_commits(&repo.work);
                }
                std::thread::sleep(Duration::from_millis(20));
            }
        });
        let went = merge(repo, AtConflict::Refuse);
        is_over.store(true, Ordering::Relaxed);
        went
    })
}

/// The index holds the merge and that work, so the merge stays, open, for the person to end.
#[test]
fn what_is_staged_during_a_hook_stays_and_the_merge_is_left_open() {
    for (body, name) in [
        ("printf 'late\\n' > late.md; git add late.md", "late.md"),
        ("printf 'late\\n' > d.md; git add d.md", "d.md"),
        ("printf 'late\\n' > c.md; git add c.md", "c.md"),
        // Its text on disk is another than the merge's, so Git takes nothing back.
        ("printf 'late\\n' > c.md", "c.md"),
    ] {
        for is_by_person in [true, false] {
            let repo = into_folder("merge-hook-staged", true);
            repo.write("b.md", "mine\n");
            let went = ended_in_a_hook(&repo, body, is_by_person);
            assert_eq!(repo.text(name), LATE, "{went:?}");
            assert_eq!(repo.text("b.md"), "mine\n", "{went:?}");
            let Became::Done(BranchMerged::Stopped { because, .. }) = &went else {
                panic!("{body}: {went:?}");
            };
            assert_eq!(*because == MergeStopped::ByPerson, is_by_person, "{went:?}");
            // As Git leaves an open one: it can be ended either way.
            fs::remove_file(repo.work.join(".git/hooks/pre-merge-commit")).unwrap();
            repo.git(&["add", name]);
            repo.git(&["commit", "-q", "--no-edit"]);
            let made = repo.git(&["log", "-1", "--format=%P%n%s"]);
            let theirs = repo.git(&["rev-parse", FEATURE]);
            assert!(made.contains(&theirs), "{made}");
            assert!(made.ends_with("Merge branch '기능/결제'"), "{made}");
            assert_eq!(repo.git(&["show", &format!("HEAD:{name}")]), LATE.trim());
        }
    }
}

/// Saved and not staged, in a file the merge leaves alone: the merge goes back, and the file is named.
#[test]
fn what_is_saved_during_a_hook_is_named_and_not_told_as_unchanged() {
    for is_by_person in [true, false] {
        let repo = into_folder("merge-hook-saved", true);
        repo.write("b.md", "mine\n");
        let went = ended_in_a_hook(&repo, "printf 'late\\n' > d.md", is_by_person);
        let Became::Done(BranchMerged::GivenUp { left, changed, .. }) = &went else {
            panic!("{went:?}");
        };
        assert_eq!((left, changed), (&names(&[]), &names(&["d.md"])));
        assert_eq!(repo.text("d.md"), LATE);
        assert_eq!(status(&repo), "M b.md\n M d.md");
    }
}

/// The other side deletes `built.txt` and ignores it, and a build in the hook makes it again.
#[test]
fn a_file_the_merge_took_away_and_a_hook_made_again_stays_and_the_merge_is_left_open() {
    for is_ignored in [true, false] {
        for is_by_person in [true, false] {
            let repo = Planted::new("merge-made-again", &[("built.txt", "old\n")]);
            repo.git(&["switch", "-q", "-c", FEATURE]);
            repo.git(&["rm", "-q", "built.txt"]);
            let rule = if is_ignored { "built.txt\n" } else { "x\n" };
            repo.commit(&[(".gitignore", rule), ("c.md", "c\n")]);
            repo.git(&["switch", "-q", "main"]);
            repo.commit(&[("e.md", "e\n")]);
            let went = ended_in_a_hook(&repo, "printf 'late\\n' > built.txt", is_by_person);
            assert_eq!(repo.text("built.txt"), LATE, "{went:?}");
            let is_stopped = matches!(went, Became::Done(BranchMerged::Stopped { .. }));
            assert!(is_stopped && is_open(&repo), "{went:?}");
        }
    }
}

/// Another program stages files all the while, also as Atlas compares the index and takes the merge back.
#[test]
fn nothing_that_is_staged_all_through_a_merge_is_deleted() {
    let mut answers = std::collections::BTreeMap::new();
    for round in 0..12 {
        let repo = into_folder("merge-staging", true);
        repo.write("b.md", "mine\n");
        // In some rounds the other one begins only as the merge ends.
        let begins = repo.dir.join("begins");
        if round % 3 == 0 {
            fs::write(&begins, "").unwrap();
        }
        let is_over = AtomicBool::new(false);
        let (went, staged) = std::thread::scope(|scope| {
            let other = scope.spawn(|| {
                let mut staged = Vec::new();
                for at in 0.. {
                    if is_over.load(Ordering::Relaxed) {
                        break;
                    }
                    if !begins.exists() {
                        std::thread::sleep(Duration::from_millis(1));
                        continue;
                    }
                    let name = format!("late-{at}.md");
                    repo.write(&name, LATE);
                    // Git refuses it while the index is another's.
                    let is_staged = run_in(&repo.work, &["add", &name]).status.success();
                    staged.push((name, is_staged));
                }
                staged
            });
            let wait = if round % 2 == 0 { "sleep 0.1; " } else { "" };
            let body = format!("{wait}: > '{}'", begins.display());
            let went = ended_in_a_hook(&repo, &body, false);
            std::thread::sleep(Duration::from_millis(50));
            is_over.store(true, Ordering::Relaxed);
            (went, other.join().unwrap())
        });
        let index = repo.git(&["ls-files"]);
        for (name, is_staged) in &staged {
            assert_eq!(repo.text(name), LATE, "{went:?}");
            let is_there = index.lines().any(|it| it == name);
            assert!(is_there || !is_staged, "{name}, {went:?}");
        }
        assert_eq!(repo.text("b.md"), "mine\n");
        let word = format!("{went:?}");
        let word = word.split([' ', '{']).next().unwrap().to_string();
        *answers.entry(word).or_insert(0) += 1;
    }
    println!("how merges beside a staging program ended: {answers:?}");
}
