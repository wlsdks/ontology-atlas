use std::fs;
use std::path::PathBuf;

use super::*;
use crate::cleanup::tests::{Repo, Running, arg, git_in};

/// A worktree outside the repository, as a task has one, on a branch nobody merged.
fn task(repo: &Repo) -> PathBuf {
    let folder = repo.dir.join("main-worktrees/one");
    repo.git(&["worktree", "add", "-q", "-b", "one", &arg(&folder)]);
    fs::write(folder.join("own.md"), "own\n").unwrap();
    git_in(&folder, &["add", "own.md"]);
    git_in(&folder, &["commit", "-qm", "own"]);
    folder
}

fn named(paths: &[&str]) -> Named {
    let paths = paths.iter().map(ToString::to_string).collect();
    Named { paths, more: 0 }
}

#[test]
fn an_unmerged_worktree_with_changes_may_go() {
    let repo = Repo::new("stay-plain");
    let folder = task(&repo);
    fs::write(folder.join("own.md"), "edited\n").unwrap();
    fs::write(folder.join("new.md"), "new\n").unwrap();
    assert_eq!(what_goes(&folder), Ok(named(&[])));
    assert_eq!(what_goes(&repo.main), Err(Stays::NoWorktree));
}

#[test]
fn whoever_works_there_and_a_lock_keep_it() {
    let repo = Repo::new("stay-held");
    let folder = task(&repo);
    let inside = Running::sleep_in(&folder);
    // The test may itself run below an agent.
    let kept = what_goes(&folder);
    assert!(
        matches!(kept, Err(Stays::Program | Stays::Agent)),
        "{kept:?}"
    );
    drop(inside);
    let inside = Running::shell_in(&folder);
    let kept = what_goes(&folder);
    assert!(
        matches!(kept, Err(Stays::Terminal | Stays::Agent)),
        "{kept:?}"
    );
    drop(inside);
    repo.git(&["worktree", "lock", &arg(&folder)]);
    assert_eq!(what_goes(&folder), Err(Stays::Locked));
}

#[test]
fn what_git_ignores_goes_only_where_nothing_is_lost_with_it() {
    let repo = Repo::new("stay-ignored");
    let folder = task(&repo);
    fs::create_dir_all(folder.join("target")).unwrap();
    fs::write(folder.join("target/CACHEDIR.TAG"), "a cache").unwrap();
    assert_eq!(what_goes(&folder), Ok(named(&[])), "it is built again");

    fs::create_dir_all(folder.join("notes")).unwrap();
    fs::write(folder.join("notes/one.md"), "mine\n").unwrap();
    let only_here = Err(Stays::OnlyHere(named(&["notes"])));
    assert_eq!(what_goes(&folder), only_here);
    fs::create_dir_all(repo.main.join("notes")).unwrap();
    fs::write(repo.main.join("notes/one.md"), "mine\n").unwrap();
    assert_eq!(what_goes(&folder), Ok(named(&["notes"])));

    fs::write(folder.join(".env.local"), "KEY=1\n").unwrap();
    fs::write(repo.main.join(".env.local"), "KEY=1\n").unwrap();
    let secret = Err(Stays::Secret(named(&[".env.local"])));
    assert_eq!(
        what_goes(&folder),
        secret,
        "no secret is read to compare it"
    );
}

#[test]
fn a_merge_under_way_keeps_it() {
    let repo = Repo::new("stay-merge");
    let folder = task(&repo);
    fs::write(repo.main.join("own.md"), "other\n").unwrap();
    repo.git(&["add", "own.md"]);
    repo.git(&["commit", "-qm", "other"]);
    let merge = std::process::Command::new("git")
        .args(["merge", "-q", "main"])
        .current_dir(&folder)
        .output()
        .unwrap();
    assert!(!merge.status.success(), "it stops with a conflict");
    assert_eq!(what_goes(&folder), Err(Stays::Unfinished));
}
