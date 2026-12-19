use super::fixture::{FixFixture, git};
use super::*;
use fix_sandbox::command_folder;

fn text(path: &Path) -> Option<String> {
    Some(path.to_str()?.to_string())
}

#[test]
fn a_fix_has_its_worktree_and_check_worktree_and_never_the_checkout() {
    let fix = FixFixture::new();
    let places = fix.session().places(&fix.starts).unwrap().sandbox;
    assert_eq!(places.folders, vec![fix.worktree.clone(), fix.base.clone()]);
    assert!(
        !places
            .folders
            .iter()
            .any(|root| fix.checkout.starts_with(root))
    );
    let worktrees = fix.checkout.join(".git/worktrees");
    assert!(
        places
            .admin_folders
            .iter()
            .all(|admin| admin.parent() == Some(&worktrees))
    );
    assert_eq!(places.admin_folders.len(), 2);
    assert_eq!(places.branch, fix.fix_id);
    assert_eq!(places.temp_parent.parent(), fix.worktree.parent());
}

#[test]
fn only_a_fix_this_run_started_or_listed_has_places() {
    let fix = FixFixture::new();
    let mut unknown = fix.session();
    unknown.fix_id = "atlas/fix-focusLater-elsewhere".to_string();
    assert!(unknown.roots(&fix.starts).is_err());
    let mut not_a_fix = fix.session();
    not_a_fix.fix_id = "main".to_string();
    assert!(not_a_fix.roots(&fix.starts).is_err());
    // Another run of the app, which has not listed the fix yet.
    assert!(fix.session().roots(&FixStarts::default()).is_err());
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
        fix.session().roots(&fix.starts).unwrap_err(),
        "worktree-gone"
    );
}

#[test]
fn edits_pass_inside_the_fix_folders_and_never_in_the_checkout() {
    let fix = FixFixture::new();
    let roots = fix.roots();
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
    assert!(!inside(&fix.worktree.join("../../../../checkout/app.ts")));
    assert!(!inside_fix_roots(&roots, Some("app.ts")));
    assert!(!inside_fix_roots(&roots, None));
}

#[test]
fn a_link_out_of_the_worktree_does_not_carry_an_edit_out() {
    let fix = FixFixture::new();
    std::os::unix::fs::symlink(&fix.checkout, fix.worktree.join("escape")).unwrap();
    let roots = fix.roots();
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
    let roots = fix.roots();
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
        fix_session_folder(&session, &fix.starts, fix.worktree.to_str().unwrap()).unwrap(),
        fix.worktree
    );
    assert_eq!(
        fix_session_folder(&session, &fix.starts, fix.checkout.to_str().unwrap()).unwrap_err(),
        "fix-cwd-outside"
    );
}
