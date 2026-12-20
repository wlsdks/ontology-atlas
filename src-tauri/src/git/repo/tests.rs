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
