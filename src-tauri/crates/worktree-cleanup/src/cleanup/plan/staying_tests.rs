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
    assert_eq!(ignored_files(&folder), Ok(vec![]));
    assert_eq!(ignored_files(&repo.main), Err(Stays::NoWorktree));
}

#[test]
fn whoever_works_there_and_a_lock_keep_it() {
    let repo = Repo::new("stay-held");
    let folder = task(&repo);
    let inside = Running::sleep_in(&folder);
    // The test may itself run below an agent.
    let kept = ignored_files(&folder);
    assert!(
        matches!(kept, Err(Stays::Program | Stays::Agent)),
        "{kept:?}"
    );
    drop(inside);
    let inside = Running::shell_in(&folder);
    let kept = ignored_files(&folder);
    assert!(
        matches!(kept, Err(Stays::Terminal | Stays::Agent)),
        "{kept:?}"
    );
    drop(inside);
    repo.git(&["worktree", "lock", &arg(&folder)]);
    assert_eq!(ignored_files(&folder), Err(Stays::Locked));
}

#[test]
fn every_ignored_file_is_named_but_what_is_made_again() {
    let repo = Repo::new("stay-ignored");
    let folder = task(&repo);
    let write = |name: &str, text: &str| {
        let place = folder.join(name);
        fs::create_dir_all(place.parent().unwrap()).unwrap();
        fs::write(place, text).unwrap();
    };
    write("target/CACHEDIR.TAG", crate::cleanup::tests::CACHE_TAG);
    write("target/.env", "of a build");
    write("rust/Cargo.toml", "[package]");
    write("rust/target/debug/out", "seeded, with no tag");
    assert_eq!(ignored_files(&folder), Ok(vec![]), "it is built again");

    write("notes/one.md", "mine\n");
    write("notes/deep/two.md", "mine\n");
    fs::create_dir_all(repo.main.join("notes")).unwrap();
    fs::write(repo.main.join("notes/one.md"), "another\n").unwrap();
    let mine = Ok(vec!["notes/deep/two.md".into(), "notes/one.md".into()]);
    assert_eq!(ignored_files(&folder), mine);
    assert_eq!(ignored_files_of_moved(&folder), mine);

    write("notes/.env.local", "KEY=1\n");
    let secret = Err(Stays::Secret(named(&["notes/.env.local"])));
    assert_eq!(ignored_files(&folder), secret);
    fs::remove_file(folder.join("notes/.env.local")).unwrap();

    for name in [
        "notes/.vault-token",
        "notes/cookies.txt",
        "notes/local.properties",
    ] {
        write(name, "opens a door\n");
        assert_eq!(ignored_files(&folder), Err(Stays::Secret(named(&[name]))));
        fs::remove_file(folder.join(name)).unwrap();
    }
    for name in ["notes/token.css", "notes/take-out-a-secret.md"] {
        write(name, "opens nothing\n");
        assert!(ignored_files(&folder).is_ok(), "{name}");
        fs::remove_file(folder.join(name)).unwrap();
    }

    let big = fs::File::create(folder.join("notes/film")).unwrap();
    big.set_len(MOST_BYTES + 1).unwrap();
    assert_eq!(
        ignored_files(&folder),
        Err(Stays::TooMuch(named(&["notes"])))
    );
}

/// Git lists the first in no way at all, and takes the second for a cache.
#[test]
fn a_repository_of_its_own_keeps_it_wherever_it_lies() {
    let repo = Repo::new("stay-own-repository");
    let folder = task(&repo);
    fs::create_dir(folder.join("pkg")).unwrap();
    fs::write(folder.join("pkg/a.txt"), "a\n").unwrap();
    git_in(&folder, &["add", "pkg"]);
    git_in(&folder, &["commit", "-qm", "pkg"]);
    git_in(&folder.join("pkg"), &["init", "-q"]);
    let kept = Err(Stays::Repositories(named(&["pkg/.git"])));
    assert_eq!(ignored_files(&folder), kept);
    assert_eq!(ignored_files_of_moved(&folder), kept);
    fs::remove_dir_all(folder.join("pkg/.git")).unwrap();
    assert_eq!(ignored_files(&folder), Ok(vec![]));

    fs::create_dir_all(folder.join("node_modules/x/.git")).unwrap();
    let kept = Err(Stays::Repositories(named(&["node_modules/x/.git"])));
    assert_eq!(ignored_files(&folder), kept);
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
    assert_eq!(ignored_files(&folder), Err(Stays::Unfinished));
}

#[test]
fn a_new_file_that_may_hold_a_secret_keeps_it_though_git_does_not_ignore_it() {
    let repo = Repo::new("stay-new-secret");
    fs::write(repo.main.join(".env"), "SHARED=1\n").unwrap();
    fs::create_dir_all(repo.main.join("secrets")).unwrap();
    fs::write(repo.main.join("secrets/of-the-test.md"), "one\n").unwrap();
    fs::write(repo.main.join("sample"), "KEY=\n").unwrap();
    repo.git(&["add", "-f", ".env", "secrets", "sample"]);
    repo.git(&["commit", "-qm", "shared"]);
    let folder = task(&repo);
    let write = |name: &str| {
        let place = folder.join(name);
        fs::create_dir_all(place.parent().unwrap()).unwrap();
        fs::write(place, "KEY=1\n").unwrap();
    };
    write(".env");
    write("secrets/of-the-test.md");
    write("own.md");
    assert_eq!(
        ignored_files(&folder),
        Ok(vec![]),
        "the commit has both names"
    );

    let stays = |names: &[&str]| {
        let secret = Err(Stays::Secret(named(names)));
        assert_eq!(ignored_files(&folder), secret);
        assert_eq!(ignored_files_of_moved(&folder), secret);
    };
    write("app/.env");
    stays(&["app/.env"]);
    git_in(&folder, &["add", "-f", "app/.env"]);
    stays(&["app/.env"]);
    fs::remove_file(folder.join("app/.env")).unwrap();
    stays(&["app/.env"]);
    git_in(&folder, &["rm", "-qf", "--cached", "app/.env"]);
    write("secrets/of-the-bank.md");
    stays(&["secrets/of-the-bank.md"]);
    fs::remove_file(folder.join("secrets/of-the-bank.md")).unwrap();
    write("app/secrets/of-the-bank.md");
    stays(&["app/secrets"]);
    fs::remove_dir_all(folder.join("app")).unwrap();
    git_in(&folder, &["mv", "sample", ".env.local"]);
    stays(&[".env.local"]);
}
