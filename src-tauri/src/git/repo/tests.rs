use super::*;
use crate::git::test_support::Scratch;
use std::fs;

#[test]
fn a_redirected_or_dangerous_toplevel_is_not_a_trustworthy_repo_root() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-toplevel");
    let repo = base.join("repo");
    fs::create_dir_all(repo.join(".git")).unwrap();
    let plain = base.join("redirect-target");
    fs::create_dir_all(&plain).unwrap();

    assert!(repo_toplevel_is_trustworthy(
        &crate::verbatim::canonicalize(&repo).unwrap()
    ));
    assert!(
        !repo_toplevel_is_trustworthy(&crate::verbatim::canonicalize(&plain).unwrap()),
        "a core.worktree redirect target holds no .git of its own"
    );
    assert!(
        !repo_toplevel_is_trustworthy(Path::new("/")),
        "the filesystem root is refused even if it held a .git"
    );
}

#[test]
fn vault_pathspec_returns_dot_when_vault_is_repo_root() {
    let root = Path::new("/repo");
    assert_eq!(vault_pathspec(root, Path::new("/repo")), ".");
}

#[test]
fn vault_pathspec_returns_relative_when_vault_nested_and_keeps_its_spelling() {
    let root = Path::new("/repo");
    for (vault, spelled) in [
        ("/repo/docs/ontology", "docs/ontology"),
        ("/repo/ notes", " notes"),
        ("/repo/-drafts/a b", "-drafts/a b"),
    ] {
        assert_eq!(vault_pathspec(root, Path::new(vault)), spelled, "{vault}");
    }
}

/// A branch without a commit, and one whose commit cannot be read, end Git's question alike.
#[test]
fn a_branch_that_cannot_be_read_is_not_one_before_its_first_commit() {
    let scratch = Scratch::new("read-head");
    let branch_file = scratch.work.join(".git/refs/heads/main");
    let first = scratch.git(&["rev-parse", "HEAD"]);
    assert_eq!(read_head(&scratch.work), Ok(Some(first.clone())));
    fs::write(&branch_file, "no commit\n").unwrap();
    let error = read_head(&scratch.work).unwrap_err();
    assert!(error.starts_with("git-command-failed"), "{error}");
    fs::write(&branch_file, format!("{first}\n")).unwrap();

    scratch.git(&["checkout", "-q", "--detach"]);
    assert_eq!(read_head(&scratch.work), Ok(Some(first)));

    // A branch below the unborn one's name is another.
    scratch.git(&["branch", "next/step"]);
    scratch.git(&["symbolic-ref", "HEAD", "refs/heads/next"]);
    assert_eq!(read_head(&scratch.work), Ok(None));
}

/// One failed run is no answer about commits.
#[cfg(unix)]
#[test]
fn a_question_for_the_commit_that_fails_is_an_error() {
    let scratch = Scratch::new("read-head-fails");
    let programs = scratch.work.with_file_name("programs");
    fs::create_dir_all(&programs).unwrap();
    let path = std::env::var("PATH").unwrap().replace('\'', "'\\''");
    let fails = format!(
        "PATH='{path}'; export PATH\n\
         case \" $* \" in *' rev-parse HEAD '*) echo 'error: no process' >&2; exit 128;; esac\n\
         exec git \"$@\""
    );
    crate::test_program::write_stand_in(&programs.join("git"), &fails);
    let wait = std::time::Duration::from_secs(60);
    let _failing = crate::git::stand_in::install(&programs, wait);
    let expected = "git-command-failed: error: no process".to_string();
    assert_eq!(read_head(&scratch.work), Err(expected));
}

/// A pipe answers only once somebody writes to it, so the read is given a thread and a limit.
#[cfg(unix)]
#[test]
fn only_a_plain_file_is_read_of_what_git_keeps() {
    let dir = crate::test_folder::TestFolder::plain("repo-plain-file");
    let at = |name: &str| dir.join(name);
    fs::write(at("plain"), "kept\n").unwrap();
    std::os::unix::fs::symlink(at("plain"), at("link")).unwrap();
    let made = std::process::Command::new("mkfifo")
        .arg(at("pipe"))
        .status();
    assert!(made.unwrap().success());
    assert_eq!(read_plain_file(&at("plain")).unwrap(), b"kept\n");
    for other in ["link", "pipe", "none"] {
        let (send, answer) = std::sync::mpsc::channel();
        let file = at(other);
        std::thread::spawn(move || send.send(read_plain_file(&file).is_err()));
        let limit = std::time::Duration::from_secs(10);
        assert_eq!(answer.recv_timeout(limit), Ok(true), "{other}");
    }
}
