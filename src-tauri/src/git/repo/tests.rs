use super::*;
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

/// A folder `notes` below a repository at `top`, in a temporary folder.
fn notes_in_a_repository(top: &str) -> (tempfile::TempDir, PathBuf, PathBuf) {
    let base = tempfile::tempdir().expect("a temporary folder");
    let top = crate::verbatim::canonicalize(base.path())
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

    let plain = crate::verbatim::canonicalize(base.path())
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
        crate::vault_root_rejection(&top),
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
    let closed = crate::verbatim::canonicalize(base.path())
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
