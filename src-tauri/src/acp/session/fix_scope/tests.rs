use super::fixture::{FIX_ID, FixFixture, git};
use super::*;

fn text(path: &Path) -> Option<String> {
    Some(path.to_str()?.to_string())
}

#[test]
fn a_fix_has_its_worktree_and_base_as_roots_and_never_the_checkout() {
    let fix = FixFixture::new();
    let roots = fix_roots(&fix.app_data, FIX_ID).unwrap();
    assert_eq!(roots, vec![fix.worktree.clone(), fix.base.clone()]);
    assert!(!roots.iter().any(|root| fix.checkout.starts_with(root)));
}

#[test]
fn only_a_worktree_on_the_fix_branch_below_atlas_folder_is_a_fix() {
    let fix = FixFixture::new();
    assert_eq!(
        fix_roots(&fix.app_data, "atlas/fix-other").unwrap_err(),
        "worktree-gone"
    );
    for refused in ["main", "atlas/fix-", "atlas/fix-a/../../b", "atlas/fix-a/b"] {
        assert_eq!(
            fix_roots(&fix.app_data, refused).unwrap_err(),
            "fix-id-rejected"
        );
    }
    // A worktree of the right name on another branch is not this fix.
    git(
        &fix.worktree,
        &["switch", "-q", "-c", "atlas/fix-elsewhere"],
    );
    assert_eq!(
        fix_roots(&fix.app_data, FIX_ID).unwrap_err(),
        "worktree-gone"
    );
}

#[test]
fn a_discarded_fix_has_no_roots() {
    let fix = FixFixture::new();
    git(
        &fix.checkout,
        &[
            "worktree",
            "remove",
            "--force",
            fix.worktree.to_str().unwrap(),
        ],
    );
    assert_eq!(
        fix_roots(&fix.app_data, FIX_ID).unwrap_err(),
        "worktree-gone"
    );
}

#[test]
fn edits_pass_inside_the_fix_folders_and_never_in_the_checkout() {
    let fix = FixFixture::new();
    let roots = fix.session().roots().unwrap();
    let inside = |path: &Path| inside_fix_roots(&roots, text(path).as_deref());
    assert!(inside(&fix.worktree.join("app.ts")));
    assert!(inside(&fix.worktree.join("src/new-file.ts")));
    assert!(inside(&fix.base.join("app.ts")));
    // ba95a928's falsifier: no file of the checked-out folder may change unasked.
    assert!(!inside(&fix.checkout.join("app.ts")));
    assert!(!inside(&fix.elsewhere.join("notes.md")));
    // The `.git` file names the repository the worktree belongs to.
    assert!(!inside(&fix.worktree.join(".git")));
    assert!(!inside(&fix.worktree.join(".env")));
    assert!(!inside(&fix.worktree.join("../checkout/app.ts")));
    assert!(!inside_fix_roots(&roots, Some("app.ts")));
    assert!(!inside_fix_roots(&roots, None));
}

#[test]
fn a_link_out_of_the_worktree_does_not_carry_an_edit_out() {
    let fix = FixFixture::new();
    std::os::unix::fs::symlink(&fix.checkout, fix.worktree.join("escape")).unwrap();
    let roots = fix.session().roots().unwrap();
    let through = fix.worktree.join("escape/app.ts");
    assert!(!inside_fix_roots(&roots, text(&through).as_deref()));
    assert_eq!(
        command_folder(&roots, text(&fix.worktree.join("escape")).as_deref()),
        None
    );
}

#[test]
fn a_command_folder_must_lie_inside_the_fix() {
    let fix = FixFixture::new();
    std::fs::create_dir_all(fix.worktree.join("src")).unwrap();
    let roots = fix.session().roots().unwrap();
    assert_eq!(command_folder(&roots, None), Some(fix.worktree.clone()));
    assert_eq!(
        command_folder(&roots, text(&fix.worktree.join("src")).as_deref()),
        Some(fix.worktree.join("src"))
    );
    assert_eq!(
        command_folder(&roots, text(&fix.base).as_deref()),
        Some(fix.base.clone())
    );
    assert_eq!(command_folder(&roots, text(&fix.checkout).as_deref()), None);
    assert_eq!(command_folder(&roots, Some("src")), None);
}

#[test]
fn a_fix_session_starts_only_in_one_of_its_folders() {
    let fix = FixFixture::new();
    let session = fix.session();
    assert_eq!(
        fix_session_folder(&session, fix.worktree.to_str().unwrap()).unwrap(),
        fix.worktree
    );
    assert_eq!(
        fix_session_folder(&session, fix.checkout.to_str().unwrap()).unwrap_err(),
        "fix-cwd-outside"
    );
    assert_eq!(checkout_folder(&fix.worktree), Some(fix.checkout.clone()));
}
