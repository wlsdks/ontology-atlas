use super::*;
use crate::test_support::Scratch;
use std::fs;

#[test]
fn a_redirected_toplevel_is_not_a_trustworthy_repo_root() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-toplevel");
    let repo = base.join("repo");
    fs::create_dir_all(repo.join(".git")).unwrap();
    let plain = base.join("redirect-target");
    fs::create_dir_all(&plain).unwrap();

    let repo = confined_files::verbatim::canonicalize(&repo).unwrap();
    assert_eq!(
        trusted_root(&repo, repo.clone()),
        Some(RepositoryTop(repo.clone()))
    );
    assert_eq!(
        trusted_root(&repo, plain),
        None,
        "a core.worktree redirect target holds no .git of its own"
    );
    let other = base.join("other");
    fs::create_dir_all(other.join(".git")).unwrap();
    assert_eq!(
        trusted_root(&repo, other),
        None,
        "another repository does not hold this folder"
    );
}

/// A folder `notes` below a repository at `top`, in a temporary folder.
fn notes_in_a_repository(top: &str) -> (tempfile::TempDir, PathBuf, PathBuf) {
    let base = tempfile::tempdir().expect("a temporary folder");
    let top = confined_files::verbatim::canonicalize(base.path())
        .unwrap()
        .join(top);
    let notes = top.join("notes");
    fs::create_dir_all(&notes).unwrap();
    let made = std::process::Command::new("git")
        .args(["init", "-q"])
        .current_dir(&top)
        .status()
        .unwrap();
    assert!(made.success());
    (base, top, notes)
}

/// A reader takes the bare code as "there is none" and says nothing, so it stands for that alone.
#[test]
fn a_repository_git_refuses_is_told_apart_from_no_repository() {
    let (base, top, notes) = notes_in_a_repository("project");
    assert_eq!(require_repo_root(&notes), Ok(top.clone()));

    fs::write(top.join(".git/config"), "[core\n").unwrap();
    let refused = require_repo_root(&notes).unwrap_err();
    assert!(
        refused.starts_with("git-repo-missing: fatal: bad config"),
        "{refused}"
    );

    let plain = confined_files::verbatim::canonicalize(base.path())
        .unwrap()
        .join("plain");
    fs::create_dir(&plain).unwrap();
    assert_eq!(require_repo_root(&plain), Err("git-repo-missing".into()));
}

/// Git opens it, and Atlas never takes such a top: below the home folder's own repository this is
/// what every plain folder answers, not a fault.
#[test]
fn a_folder_below_a_top_atlas_never_reads_is_in_no_repository() {
    let (_base, top, notes) = notes_in_a_repository("Some.app");
    assert_eq!(
        granted_vault::vault_root_rejection(&top),
        Some("bundle-directory"),
        "the top is one Atlas never reads"
    );
    assert_eq!(require_repo_root(&notes), Err("git-repo-missing".into()));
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

/// Whether a `.git` lies there is not known, so neither question says that none does.
#[cfg(unix)]
#[test]
fn a_folder_atlas_may_not_look_into_is_not_called_one_without_a_repository() {
    use std::os::unix::fs::PermissionsExt;

    let base = tempfile::tempdir().expect("a temporary folder");
    let closed = confined_files::verbatim::canonicalize(base.path())
        .unwrap()
        .join("closed");
    fs::create_dir(&closed).unwrap();
    fs::set_permissions(&closed, fs::Permissions::from_mode(0o000)).unwrap();
    let located = locate_repository(&closed, || false);
    let is_said_absent = has_no_git_entry(&closed);
    fs::set_permissions(&closed, fs::Permissions::from_mode(0o755)).unwrap();

    assert!(!is_said_absent);
    assert!(located.is_err(), "said to be in or in no repository");
    assert!(matches!(
        locate_repository(&closed, || false),
        Ok(RepositoryAround::NoRepository)
    ));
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
    test_git_settings::write_stand_in(&programs.join("git"), &fails);
    let wait = std::time::Duration::from_secs(60);
    let _failing = crate::test_git::stand_in::install(&programs, wait);
    let expected = "git-command-failed: error: no process".to_string();
    assert_eq!(read_head(&scratch.work), Err(expected));
}

#[test]
fn a_project_is_the_main_checkout_and_a_folder_without_a_repository_is_its_own() {
    let scratch = Scratch::new("project-around");
    let work = confined_files::verbatim::canonicalize(&scratch.work).unwrap();
    let beside = work.with_file_name("beside");
    scratch.git(&["worktree", "add", "-q", beside.to_str().unwrap()]);
    let within = beside.join("notes");
    fs::create_dir(&within).unwrap();
    assert_eq!(project_around(&within), Ok(work));
    let plain = crate::test_folder::TestFolder::plain("project-of-none");
    assert_eq!(project_around(&plain), Ok(plain.to_path_buf()));
}

#[cfg(unix)]
#[test]
fn a_question_for_the_project_that_fails_is_an_error_and_not_the_folder() {
    let scratch = Scratch::new("project-fails");
    let programs = scratch.work.with_file_name("programs");
    fs::create_dir_all(&programs).unwrap();
    let fails = "echo 'error: no process' >&2; exit 128";
    test_git_settings::write_stand_in(&programs.join("git"), fails);
    let wait = std::time::Duration::from_secs(60);
    let _failing = crate::test_git::stand_in::install(&programs, wait);
    assert!(project_around(&scratch.work).is_err());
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
