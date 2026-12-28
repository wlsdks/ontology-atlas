//! Nothing is lost while changes are put aside: not when Atlas ends at any step, and not when another
//! program writes at any step.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::thread;

use confined_files::fault_points::{Fault, FaultRun, Operation};
use granted_vault::EnforcedScope;

use super::*;

const ASIDE: &str = ".atlas-set-aside";
const LATER: &str = "written meanwhile\n";

/// What another program does at one moment, and the text it writes over itself.
type Other = (&'static str, &'static str, fn(&Path));

const OTHERS: [Other; 6] = [
    ("a new file", "", |work| write_in(work, "나중 것.md", LATER)),
    ("an edit of a committed file", "edited\n", |work| {
        write_in(work, "b.md", LATER);
    }),
    ("an edit of a new file", "new\n", |work| {
        write_in(work, "새 폴더/새 것.md", LATER);
    }),
    ("an edit of a staged file", "staged and edited\n", |work| {
        write_in(work, NOTE, LATER);
    }),
    ("a whole new text by a rename", "edited\n", |work| {
        write_in(work, "../apart", LATER);
        fs::rename(work.join("../apart"), work.join("b.md")).unwrap();
    }),
    ("a file where one was deleted", "", |work| {
        write_in(work, "지울 것.md", LATER);
    }),
];

/// The texts that `before` had and nobody can reach now.
fn lost(before: &BTreeSet<Vec<u8>>, repo: &Planted) -> Vec<String> {
    let now = repo.texts();
    let lost = before.difference(&now);
    lost.map(|text| String::from_utf8_lossy(text).into_owned())
        .collect()
}

#[test]
fn plain_git_reads_shows_and_pops_it() {
    let repo = with_changes("aside-plain");
    let before = repo.everything();
    let stash = repo.stash();
    assert!(!repo.work.join(ASIDE).exists());
    let tip = repo.git(&["log", "-1", "--format=%h %s"]);
    let list = repo.git(&["stash", "list", "--format=%H %gs"]);
    assert_eq!(list, format!("{stash} WIP on main: {tip}"));
    let parents = repo.git(&[
        "log",
        "-2",
        "--no-walk=unsorted",
        "--format=%s",
        &format!("{stash}^2"),
        &format!("{stash}^3"),
    ]);
    assert_eq!(
        parents,
        format!("index on main: {tip}\nuntracked files on main: {tip}")
    );
    let shown = repo.git(&[
        "-c",
        "core.quotePath=false",
        "stash",
        "show",
        "--include-untracked",
        "--name-only",
    ]);
    assert_eq!(shown.lines().count(), 5, "{shown}");
    repo.git(&["stash", "pop", "-q", "--index"]);
    assert_eq!(repo.everything(), before);

    // And it is the stash Git would have made.
    let trees = |stash: &str| {
        ["", "^2", "^3"].map(|part| repo.git(&["rev-parse", &format!("{stash}{part}^{{tree}}")]))
    };
    let ours = trees(&stash);
    repo.git(&["stash", "push", "-q", "--include-untracked"]);
    assert_eq!(trees("stash@{0}"), ours);
}

/// Whatever is dropped, each text is in its place or in a stash of the list that the answer names.
#[test]
fn a_program_that_drops_the_stash_meanwhile_costs_no_text() {
    let drops: [&[&str]; 2] = [&["stash", "drop", "-q"], &["stash", "clear"]];
    thread::scope(|scope| {
        for drops in drops {
            scope.spawn(move || {
                for at in 0.. {
                    let repo = with_changes("aside-dropped");
                    let (before, work) = (repo.texts(), repo.work.clone());
                    let other = Fault::Meanwhile(Box::new(move || {
                        // There may be none yet.
                        run_in(&work, drops);
                    }));
                    let run = FaultRun::under(&repo.work, at, other);
                    let went = repo.stash_as(None);
                    let reached = run.reached();
                    drop(run);
                    if reached.is_none() {
                        assert!(at > 20, "{at}");
                        break;
                    }
                    let say = format!("{drops:?} at {at} {reached:?}: {went:?}");
                    assert_eq!(lost(&before, &repo), Vec::<String>::new(), "{say}");
                    let Became::Done(StashMade::Made { stash, left }) = went else {
                        panic!("{say}");
                    };
                    assert_eq!((repo.stashes(), left), (vec![stash], Vec::new()), "{say}");
                }
            });
        }
    });
}

/// The stash is the only place of a text then, wherever the press was.
#[test]
fn a_program_that_clears_the_folder_meanwhile_costs_no_text() {
    let clears: [&[&str]; 3] = [
        &["clean", "-q", "-f", "-d", "-x"],
        &["reset", "-q", "--hard"],
        &["clean", "-q", "-f", "-d"],
    ];
    thread::scope(|scope| {
        for clear in clears {
            scope.spawn(move || {
                let mut is_on_list = false;
                for at in 0.. {
                    let repo = with_changes("aside-cleared");
                    // Git takes an ignored file away by itself.
                    fs::remove_file(repo.work.join(".env")).unwrap();
                    let (before, work) = (repo.texts(), repo.work.clone());
                    let other = Fault::Meanwhile(Box::new(move || {
                        git_in(&work, clear);
                    }));
                    let run = FaultRun::under(&repo.work, at, other);
                    let went = repo.stash_as(None);
                    let reached = run.reached();
                    drop(run);
                    if reached.is_none() {
                        assert!(at > 20, "{at}");
                        break;
                    }
                    let say = format!("{clear:?} at {at} {reached:?}: {went:?}");
                    // Git runs for the first time to put the stash on its list.
                    is_on_list |= matches!(reached, Some((Operation::Answer, _)));
                    if !is_on_list && matches!(went, Became::NotDone(_)) {
                        // The press ended before that, and took nothing away itself.
                        continue;
                    }
                    assert_eq!(lost(&before, &repo), Vec::<String>::new(), "{say}");
                    if let Became::Done(StashMade::Made { stash, .. }) = went {
                        assert_eq!(repo.stashes(), [stash], "{say}");
                    }
                }
            });
        }
    });
}

/// `at` counts every file Atlas makes, moves or removes in the folder, and each turn of Git between.
#[test]
fn another_program_that_writes_at_any_step_loses_nothing_and_is_named() {
    // Side by side, each in repositories of its own.
    thread::scope(|scope| {
        for other in OTHERS {
            scope.spawn(move || loses_nothing_beside(other));
        }
    });
}

fn loses_nothing_beside((what, written_over, write): Other) {
    let mut steps = 0;
    for at in 0.. {
        let repo = with_changes("aside-meanwhile");
        let (all, before) = (repo.everything(), repo.texts());
        let work = repo.work.clone();
        let fault = Fault::Meanwhile(Box::new(move || write(&work)));
        let run = FaultRun::under(&repo.work, at, fault);
        let went = repo.stash_as(None);
        let reached = run.reached();
        drop(run);
        let say = format!("{what} at {at} {reached:?}: {went:?}");
        if reached.is_none() {
            break;
        }
        steps += 1;
        let mut lost = lost(&before, &repo);
        lost.retain(|text| text != written_over);
        assert_eq!(lost, Vec::<String>::new(), "{say}");
        assert!(repo.texts().contains(LATER.as_bytes()), "{say}");
        assert!(!repo.work.join(ASIDE).exists(), "{say}");
        match went {
            Became::Done(StashMade::Refused { why }) => {
                assert!(matches!(why, BranchRefusal::BeingWritten { .. }), "{say}");
                assert_eq!(repo.stashes(), Vec::<String>::new(), "{say}");
                // Every other file is as it was.
                let now = repo.everything().files;
                let is_same = |(name, text): &(&PathBuf, &Vec<u8>)| now.get(*name) == Some(text);
                assert!(
                    all.files.iter().filter(|it| !is_same(it)).count() <= 1,
                    "{say}"
                );
            }
            Became::Done(StashMade::Made { left, .. }) => assert!(!left.is_empty(), "{say}"),
            _ => panic!("{say}"),
        }
    }
    assert!(steps > 20, "{what}: {steps}");
}

const WORK: &str = "ATLAS_CRASH_WORK";
const DIES: &str = "ATLAS_TEST_FAULT";
const DIED: i32 = 9;

fn stash_noted(work: &Path) -> Became<StashMade, BranchActFailure> {
    let _scope = EnforcedScope::as_the_app(work, &[]);
    let asked = ToStash {
        vault: work.into(),
        message: None,
    };
    let Ok(stashable) = asked.read() else {
        panic!("nothing stands against it");
    };
    // As the act log is told.
    let notes = |stash: &str| fs::write(work.join("../noted"), stash).is_ok();
    asked.make(&a_turn(), &stashable, &notes)
}

#[test]
#[ignore = "another test starts it, and it dies"]
fn an_atlas_that_dies_while_it_puts_aside() {
    let work = PathBuf::from(std::env::var(WORK).unwrap());
    let went = stash_noted(&work);
    if matches!(went, Became::NotDone(_)) {
        println!("{NOT_DONE} {went:?}");
    }
    assert!(
        matches!(went, Became::Done(StashMade::Made { .. })),
        "{went:?}"
    );
}

const NOT_DONE: &str = "the press answered that nothing was done:";

/// Whether the press ended before it began. On a busy machine each run of Git may pass its limit, and
/// what the press answers then is checked instead ([`super::git_ended`]).
fn was_late(atlas: &Output) -> bool {
    atlas.status.code() != Some(DIED) && String::from_utf8_lossy(&atlas.stdout).contains(NOT_DONE)
}

/// Each text is in the folder or in a stash that was noted, and the next look puts back what was aside.
#[test]
fn an_atlas_that_dies_at_any_step_loses_nothing() {
    let status = |repo: &Planted| repo.git(&["status", "--porcelain", "-uall"]);
    let (mut steps, mut stayed) = (0, 0);
    for at in 0.. {
        let repo = with_changes("aside-dies");
        let (before, was) = (repo.texts(), status(&repo));
        let test = "stashes::tests::putting_aside::an_atlas_that_dies_while_it_puts_aside";
        let atlas = Command::new(std::env::current_exe().unwrap())
            .args([test, "--ignored", "--exact", "--nocapture"])
            .env(WORK, &repo.work)
            .env(DIES, format!("dies:{at}:{}", repo.work.display()))
            .output()
            .unwrap();
        let said = String::from_utf8_lossy(&atlas.stderr).into_owned();
        if atlas.status.success() {
            break;
        }
        if was_late(&atlas) {
            // Nothing was begun, so this step was not reached.
            assert_eq!(status(&repo), was, "at {at}: {said}");
            assert_eq!(repo.stashes(), Vec::<String>::new(), "at {at}: {said}");
            assert!(at < 200, "it is late each time: {said}");
            continue;
        }
        assert_eq!(atlas.status.code(), Some(DIED), "at {at}: {said}");
        steps += 1;
        let noted = fs::read_to_string(repo.dir.join("noted")).unwrap_or_default();
        assert_eq!(
            lost(&before, &repo),
            Vec::<String>::new(),
            "at {at}: {said}"
        );
        for stash in repo.stashes() {
            assert_eq!(stash, noted, "at {at}: {said}");
        }

        // A later look, by which nothing is aside any more.
        let is_clean = |repo: &Planted| status(repo).is_empty();
        let was_cleared = is_clean(&repo);
        let made = repo.work.join(ASIDE).join("1");
        let is_begun = ["list", "cleared", "held", "next", "over"]
            .iter()
            .any(|name| made.join(name).exists());
        let is_listed = !repo.stashes().is_empty();
        let told = repo.one(&noted).listed();
        if is_begun && is_listed {
            let Err(Halted::Refused(BranchRefusal::FoundAside { found })) = &told else {
                panic!("at {at}: {said}, {told:?}");
            };
            assert_eq!(found.stashes, [noted.as_str()], "at {at}: {said}");
            // Where the folder is not clear, its files are named as back.
            assert_eq!(found.back.is_empty(), is_clean(&repo), "at {at}: {found:?}");
            assert!(repo.one(&noted).listed().is_ok(), "at {at}: {said}");
        }
        assert_eq!(
            repo.one(&noted).top(),
            Ok(repo.work.clone()),
            "at {at}: {said}"
        );
        if was_cleared {
            // Every file is in the stash, and none moves again.
            assert!(is_clean(&repo), "at {at}: {said}, {told:?}");
            stayed += 1;
            assert_eq!(repo.stashes(), [noted.as_str()], "at {at}: {said}");
        }
        assert_eq!(
            lost(&before, &repo),
            Vec::<String>::new(),
            "at {at}: {said}"
        );
        if repo.stashes().is_empty() {
            assert_eq!(status(&repo), was, "at {at}: {said}");
        }
        // And one that begins again ends well.
        if !repo.git(&["status", "--porcelain"]).is_empty() {
            repo.stash();
            assert!(!repo.work.join(ASIDE).exists(), "at {at}: {said}");
        }
    }
    assert!(steps > 20 && stayed > 3, "{steps}, {stayed}");
}

/// This test program again, as another Atlas that makes one press or one look and may die at `dies`.
fn another_atlas(repo: &Planted, does: &str, ends_at: Option<usize>) -> Command {
    let test = "stashes::tests::putting_aside::another_atlas_at_work";
    let mut atlas = Command::new(std::env::current_exe().unwrap());
    atlas.args([test, "--ignored", "--exact", "--nocapture"]);
    atlas.env(WORK, &repo.work).env(DOES, does);
    if let Some(at) = ends_at {
        atlas.env(DIES, format!("dies:{at}:{}", repo.work.display()));
    }
    atlas.stdout(Stdio::piped()).stderr(Stdio::piped());
    atlas
}

const DOES: &str = "ATLAS_CRASH_DOES";

#[test]
#[ignore = "another test starts it"]
fn another_atlas_at_work() {
    let work = PathBuf::from(std::env::var(WORK).unwrap());
    let does = std::env::var(DOES).unwrap();
    if does == "look" {
        let _scope = EnforcedScope::as_the_app(&work, &[]);
        let _ = OneStash::of(work.as_path().into(), "").top();
        return;
    }
    match stash_noted(&work) {
        Became::Done(StashMade::Made { stash, .. }) => println!("made {stash}"),
        other @ Became::NotDone(_) => println!("{NOT_DONE} {other:?}"),
        other => println!("{other:?}"),
    }
}

/// The press is cut off, the person writes on, and the look that puts things back is cut off too.
#[test]
fn a_look_that_dies_at_any_step_loses_nothing_that_was_written_since() {
    const SINCE: [&str; 2] = ["b.md", "새 폴더/새 것.md"];
    let died = |atlas: &Output| atlas.status.code() == Some(DIED);
    let (mut presses, mut looks) = (0, 0);
    for press in (0..).step_by(2) {
        for look in 0.. {
            let repo = with_changes("aside-dies-twice");
            let cut_off = another_atlas(&repo, "press", Some(press)).output().unwrap();
            if was_late(&cut_off) {
                assert!(press < 200, "it is late each time: {cut_off:?}");
                break;
            }
            if !died(&cut_off) {
                assert!(presses > 2 && looks > 10, "{presses}, {looks}");
                return;
            }
            let held = repo.work.join(ASIDE).join("1/held/0");
            if !held.exists() {
                break;
            }
            presses += usize::from(look == 0);
            for name in SINCE {
                repo.write(name, &format!("hours of work on {name}\n"));
            }
            let texts = repo.texts();
            let looked = another_atlas(&repo, "look", Some(look)).output().unwrap();
            if !died(&looked) {
                break;
            }
            looks += 1;
            let _ = repo.one("").top();
            let mut lost = lost(&texts, &repo);
            // Not what is Atlas's own: the list, the rule, and copies of what is committed.
            let own = ["*\n", "one\n", "b\n", "x\n"];
            lost.retain(|text| !text.contains('\0') && !own.contains(&text.as_str()));
            assert_eq!(lost, Vec::<String>::new(), "{press}, {look}");
        }
    }
}

/// Two programs, each with a door of its own, press at one moment, and a third one looks.
#[test]
fn two_atlas_programs_make_one_stash_and_neither_takes_it_off() {
    let mut rounds = 0;
    for _ in 0..8 {
        let repo = with_changes("aside-two");
        let before = repo.texts();
        let begun = ["press", "press", "look"]
            .map(|does| another_atlas(&repo, does, None).spawn().unwrap());
        let said = begun.map(|atlas| {
            let out = atlas.wait_with_output().unwrap();
            assert!(out.status.success(), "{out:?}");
            String::from_utf8(out.stdout).unwrap()
        });
        let made = |said: &String| Some(said.split_once("made ")?.1.lines().next()?.to_string());
        let made: Vec<String> = said.iter().filter_map(made).collect();
        assert_eq!(repo.stashes(), made, "{said:?}");
        if said.iter().filter(|it| it.contains(NOT_DONE)).count() == 2 {
            // On a busy machine both may be late.
            assert_eq!(lost(&before, &repo), Vec::<String>::new(), "{said:?}");
            continue;
        }
        rounds += 1;
        assert_eq!(made.len(), 1, "{said:?}");
        assert_eq!(repo.git(&["status", "--porcelain"]), "", "{said:?}");
        assert_eq!(lost(&before, &repo), Vec::<String>::new(), "{said:?}");
    }
    assert!(rounds > 0, "both were late each time");
}

/// Git makes one commit of the same changes in the same second.
#[test]
fn a_stash_that_was_on_the_list_before_the_press_is_not_the_one_it_makes() {
    let repo = with_changes("aside-same");
    let first = repo.stash();
    repo.git(&["stash", "apply", "-q", "--index", &first]);
    let second = repo.stash();
    assert_eq!(repo.stashes(), [second, first]);
}

/// Measured by hand, with the numbers in the decision record:
/// `ATLAS_FILES=3000 cargo test -p branch-acts how_long -- --ignored --nocapture`.
#[test]
#[ignore = "it measures"]
fn how_long_a_stash_takes() {
    let of = |name: &str| {
        std::env::var(name)
            .ok()
            .and_then(|it| it.parse::<usize>().ok())
    };
    let (files, bytes) = (
        of("ATLAS_FILES").unwrap_or(30),
        of("ATLAS_BYTES").unwrap_or(2000),
    );
    let repo = Planted::new("aside-long", &[("a.md", "a\n")]);
    let text = |at: usize, by: &str| format!("{by} {at}\n").repeat(bytes / 8 + 1);
    // Half of them are committed, and half are new.
    for at in 0..files / 2 {
        repo.write(&format!("old {}/{at}.md", at % 100), &text(at, "one"));
    }
    repo.commit(&[]);
    repo.git(&["add", "."]);
    repo.commit(&[]);
    for at in 0..files {
        let folder = if at < files / 2 { "old" } else { "new" };
        repo.write(&format!("{folder} {}/{at}.md", at % 100), &text(at, "two"));
    }
    let begun = std::time::Instant::now();
    let stash = repo.stash();
    let put_aside = begun.elapsed();
    let begun = std::time::Instant::now();
    assert_eq!(repo.give_back(&stash), returned());
    eprintln!(
        "{files} files of {bytes} bytes: {put_aside:?}, back after {:?}",
        begun.elapsed()
    );
    repo.git(&["add", "."]);
    let begun = std::time::Instant::now();
    repo.git(&["stash", "push", "-q", "-u"]);
    eprintln!("Git alone, all staged: {:?}", begun.elapsed());
}
