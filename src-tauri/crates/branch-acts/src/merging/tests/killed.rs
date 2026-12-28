//! Atlas ends while it takes back a merge that was ended in a hook, and holds Git's lock of the index
//! then. The next look finds the merge as the hook left it, or all as before the press, and no lock.

use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use super::hooks::hook;
use super::*;

const WORK: &str = "ATLAS_KILLED_WORK";
const BODY: &str = "ATLAS_KILLED_BODY";

/// The other side also deletes a file. This one has an edit, a hidden edit and a new file.
fn that_a_hook_ends() -> Planted {
    let repo = with_an_edit();
    repo.git(&["update-index", "--assume-unchanged", "d.md"]);
    repo.write("d.md", "hidden\n");
    repo
}

fn with_an_edit() -> Planted {
    let files = [("b.md", "b\n"), ("d.md", "d\n"), ("gone.md", "gone\n")];
    let repo = Planted::new("merge-killed", &files);
    repo.git(&["switch", "-q", "-c", FEATURE]);
    repo.git(&["rm", "-q", "gone.md"]);
    repo.commit(&[("c.md", "c\n"), ("새 곳/n.md", "n\n")]);
    repo.git(&["switch", "-q", "main"]);
    repo.commit(&[("e.md", "e\n")]);
    repo.write("b.md", "mine\n");
    repo.write("새 것.md", "new\n");
    hook(&repo, "pre-merge-commit", "kill -9 $PPID");
    repo
}

#[test]
#[ignore = "another test starts it, and kills it"]
fn another_atlas_at_work() {
    let repo = Planted::at(PathBuf::from(std::env::var(WORK).unwrap()));
    let press = || merge(&repo, AtConflict::Refuse);
    let went = match std::env::var(BODY) {
        Ok(body) => repo.beside("--merge", &body, press),
        Err(_) => press(),
    };
    println!("{went:?}");
}

fn another_atlas(repo: &Planted) -> Command {
    another_atlas_of(Command::new(std::env::current_exe().unwrap()), repo)
}

fn another_atlas_of(mut atlas: Command, repo: &Planted) -> Command {
    atlas
        .args(["merging::tests::killed::another_atlas_at_work"])
        .args(["--ignored", "--exact"])
        .env(WORK, &repo.work)
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    atlas
}

/// A folder killed before it had its lock, or as it went, holds nobody off and can stay.
fn is_locked(repo: &Planted) -> bool {
    has_in_git(repo, |name, entry| {
        name == "index.lock"
            || name.starts_with("atlas-index-lock") && entry.path().join("lock").exists()
    })
}

fn is_begun(repo: &Planted) -> bool {
    has_in_git(repo, |name, _| name.starts_with("atlas-index-lock"))
}

fn has_in_git(repo: &Planted, is_it: impl Fn(&str, &fs::DirEntry) -> bool) -> bool {
    let mut all = fs::read_dir(repo.work.join(".git")).unwrap().flatten();
    all.any(|entry| is_it(&entry.file_name().to_string_lossy(), &entry))
}

/// Answers whether the merge was taken back.
fn is_whole_at_the_next_look(repo: &Planted) -> bool {
    repo.write("늦은 것.md", "late\n");
    // An agent, at once: Git may refuse it still, and loses nothing.
    let _ = run_in(&repo.work, &["add", "늦은 것.md"]);
    let begun = Instant::now();
    let against = loop {
        let against = look(&repo.vault(), &local(FEATURE)).unwrap().against;
        if !is_locked(repo) {
            break against;
        }
        assert!(begun.elapsed().as_secs() < 10, "it stays locked");
    };
    repo.git(&["add", "늦은 것.md"]);
    let is_hidden = repo.git(&["ls-files", "-v", "d.md"]).starts_with('h');
    let d = if is_hidden { "hidden\n" } else { "d\n" };
    let texts = [("b.md", "mine\n"), ("d.md", d), ("새 것.md", "new\n")];
    for (name, text) in texts.into_iter().chain([("늦은 것.md", "late\n")]) {
        assert_eq!(repo.text(name), text, "{against:?}");
    }
    let status = repo.git(&["-c", "core.quotePath=false", "status", "--short"]);
    let status = status.replace('"', "");
    let mut status: Vec<&str> = status.lines().map(str::trim).collect();
    status.sort_unstable();
    let own = ["?? 새 것.md", "A  늦은 것.md", "M b.md"];
    let is_back = status == own;
    if !is_back {
        let mut all = own.to_vec();
        all.extend(["A  c.md", "A  새 곳/n.md", "D  gone.md"]);
        all.sort_unstable();
        assert_eq!(status, all, "{against:?}");
        repo.git(&["reset", "-q", "늦은 것.md"]);
        let left = BranchRefusal::LeftByMerge {
            files: names(&["c.md", "gone.md", "새 곳/n.md"]),
        };
        assert_eq!(looked(repo, &local(FEATURE)).against, Some(left));
    }
    is_back
}

#[test]
fn a_way_back_that_ends_before_or_after_git_did_it_is_whole_at_the_next_look() {
    let gone = "kill -9 $PPID; while kill -0 $PPID; do sleep 0.01; done 2> /dev/null; exit 1";
    for (body, is_done) in [
        (gone.to_string(), false),
        (format!("git \"$@\"; {gone}"), true),
    ] {
        let repo = that_a_hook_ends();
        let died = another_atlas(&repo).env(BODY, body).status().unwrap();
        assert!(!died.success() && is_locked(&repo), "{died:?}");
        assert_eq!(is_whole_at_the_next_look(&repo), is_done);
    }
}

/// At one moment after the other of the time it holds the lock. Over more by hand:
/// `ATLAS_KILLS=400 cargo test -p branch-acts killed_at_any_moment -- --nocapture`.
#[test]
fn a_way_back_killed_at_any_moment_is_whole_at_the_next_look() {
    killed_at_any_moment(that_a_hook_ends, Command::new);
}

/// As on an exFAT disk, where a hidden edit stands against the merge.
#[cfg(target_os = "macos")]
#[test]
fn a_way_back_without_hard_links_killed_at_any_moment_is_whole_at_the_next_look() {
    killed_at_any_moment(with_an_edit, |program: PathBuf| {
        test_git_settings::without_hard_links(&program)
    });
}

fn killed_at_any_moment(scene: fn() -> Planted, run: impl Fn(PathBuf) -> Command) {
    let kills: u32 = std::env::var("ATLAS_KILLS").map_or(16, |it| it.parse().unwrap());
    let (mut open, mut back, mut late) = (0, 0, 0);
    for at in 0..kills {
        let repo = scene();
        let run = run(std::env::current_exe().unwrap());
        let mut atlas = another_atlas_of(run, &repo).spawn().unwrap();
        while !is_begun(&repo) && atlas.try_wait().unwrap().is_none() {
            std::hint::spin_loop();
        }
        std::thread::sleep(Duration::from_millis(100) * at / kills);
        atlas.kill().unwrap();
        late += u32::from(atlas.wait().unwrap().success());
        if is_whole_at_the_next_look(&repo) {
            back += 1;
        } else {
            open += 1;
        }
    }
    println!("{kills} kills: {open} merges in the index, {back} taken back, {late} too late");
}

/// The page looks before each press, and no press relies on it.
#[test]
fn the_next_press_ends_a_way_back_that_was_cut_off_too() {
    let gone = "kill -9 $PPID; while kill -0 $PPID; do sleep 0.01; done 2> /dev/null; exit 1";
    let repo = that_a_hook_ends();
    let _ = another_atlas(&repo).env(BODY, gone).status().unwrap();
    let begun = Instant::now();
    let why = loop {
        let why = why_not(&repo, AtConflict::Refuse);
        let is_locked = matches!(why, BranchRefusal::Locked { .. });
        // The stand-in for Git may still be ending.
        if !is_locked || begun.elapsed().as_secs() > 5 {
            break why;
        }
    };
    let files = names(&["c.md", "gone.md", "새 곳/n.md"]);
    assert_eq!(why, BranchRefusal::LeftByMerge { files });
    assert!(!is_locked(&repo));
}

/// A lock is what stands in the way then, whatever the files look like meanwhile.
#[test]
fn a_git_at_work_is_named_before_any_file() {
    let repo = two_sides("merge-lock-first");
    repo.write("그쪽 것.md", "mine\n");
    let lock = repo.work.join(".git/index.lock");
    fs::write(&lock, "").unwrap();
    let against = looked(&repo, &local(FEATURE)).against;
    assert!(
        matches!(against, Some(BranchRefusal::Locked { .. })),
        "{against:?}"
    );
    fs::remove_file(lock).unwrap();
    let against = looked(&repo, &local(FEATURE)).against;
    assert!(
        matches!(against, Some(BranchRefusal::InWay { .. })),
        "{against:?}"
    );
}
