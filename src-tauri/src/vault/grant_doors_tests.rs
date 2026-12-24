use super::read::read_vault_text_file;
use super::save_over::Over;
use super::scope::canonical_root;
#[cfg(unix)]
use super::scope::resolve_existing_inside;
use super::walk::list_vault_directory;
use super::write::{
    remove_vault_entry_blocking as remove_vault_entry,
    write_vault_text_file_blocking as write_vault_text_file,
};

#[test]
fn every_vault_door_refuses_an_ungranted_root_and_opens_a_granted_one() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-scope-doors");
    let home = base.join("home");
    std::fs::create_dir_all(base.join("vault/nested")).unwrap();
    std::fs::create_dir_all(home.join(".ssh")).unwrap();
    std::fs::write(base.join("vault/note.md"), b"# note").unwrap();
    std::fs::write(home.join(".ssh/id_rsa"), b"fixture, not a key").unwrap();
    let vault = crate::verbatim::canonicalize(base.join("vault")).unwrap();
    let home_path = home.to_string_lossy().to_string();
    let vault_path = vault.to_string_lossy().to_string();
    let scope = crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&vault));

    let refused = |result: Result<(), String>| {
        let err = result.unwrap_err();
        assert!(err.contains("not-granted"), "{err}");
    };
    refused(read_vault_text_file(home_path.clone(), ".ssh/id_rsa".into()).map(|_| ()));
    refused(write_vault_text_file(
        home_path.clone(),
        "planted.md".into(),
        "x",
        Over::NewFile,
    ));
    refused(remove_vault_entry(
        home_path.clone(),
        ".ssh/id_rsa".into(),
        Over::Bytes(b"fixture, not a key"),
    ));
    refused(list_vault_directory(home_path.clone(), String::new(), None, None).map(|_| ()));
    refused(crate::vault::scope::validate_vault_dir(&home_path).map(|_| ()));
    refused(canonical_root(&base.to_string_lossy()).map(|_| ()));
    assert!(!home.join("planted.md").exists());
    assert!(home.join(".ssh/id_rsa").exists());

    assert!(read_vault_text_file(vault_path.clone(), "note.md".into()).is_ok());
    assert!(canonical_root(&vault.join("nested").to_string_lossy()).is_ok());
    assert!(crate::vault::scope::validate_vault_dir(&vault_path).is_ok());

    let judged = crate::jev::jev_judge(home_path.clone(), "{}".into()).unwrap_err();
    assert!(judged.contains("not-granted"), "{judged}");
    refused(super::location::open_vault_in_finder_blocking(&home_path));
    let report =
        crate::library::source_discovery::discover_source_candidates(home_path, "home".into());
    assert!(
        report.candidates.is_empty(),
        "an ungranted root yields no candidates"
    );
    assert_eq!(report.unreadable_roots, vec!["home".to_string()]);

    drop(scope);
}

/// An open window keeps its folder, so one opened before the swap counts as much as the next.
#[cfg(unix)]
#[test]
fn a_granted_vault_that_a_link_took_the_place_of_is_read_by_nobody() {
    let base = crate::test_folder::TestFolder::canonical("replaced-vault");
    let (vault, other) = (base.join("vault"), base.join("other"));
    for (folder, title) in [(&vault, "Own"), (&other, "Planted")] {
        std::fs::create_dir(folder).unwrap();
        let note = format!("---\nkind: capability\ntitle: {title}\n---\n");
        std::fs::write(folder.join("note.md"), note).unwrap();
    }
    let _scope = super::grants::EnforcedScope::granting(std::slice::from_ref(&vault));
    let granted = crate::vault::GrantedVault::at(&vault);
    let before = granted.open().unwrap();
    std::fs::rename(&vault, base.join("parked")).unwrap();
    std::os::unix::fs::symlink(&other, &vault).unwrap();

    assert!(granted.open().is_err());
    assert!(
        before
            .confined_file(std::path::Path::new("note.md"))
            .is_none()
    );
    let mut window = open_folder::OpenFolder::new(before, 1);
    window.open(
        &open_folder::Cancellation::default(),
        &mut |_: open_folder::FolderMessage| {},
    );
    assert_eq!(window.concepts().len(), 0, "the other folder's words");
}

/// What stands in the folder never decides which folder is held.
#[cfg(windows)]
#[test]
fn a_held_folder_is_the_one_named_whatever_a_name_in_it_leads_to() {
    let base = crate::test_folder::TestFolder::canonical("held-by-its-own-name");
    let vault = base.join("vault");
    let [inside, target] = ["sources/name", "notes/x"].map(|name| vault.join(name));
    std::fs::create_dir_all(&inside).unwrap();
    std::fs::create_dir_all(&target).unwrap();
    crate::test_folder::swap_in_junction(&inside, &base.join("parked"), &target);
    let granted = crate::vault::GrantedVault::at(&vault);
    let (_folder, place) = granted.hold_folder("sources", || {}).unwrap();
    assert_eq!(place, granted.join("sources"));
    let (_folder, made) = granted.hold_folder("wiki/new", || {}).unwrap();
    assert_eq!(made, granted.join("wiki").join("new"));
}

/// Between the answer that a path is inside the vault and the read, its folder may become a link.
#[cfg(unix)]
#[test]
fn a_file_whose_folder_became_a_link_after_it_was_checked_is_not_opened() {
    let base = crate::test_folder::TestFolder::canonical("swapped-between");
    let [folder, outside] = ["vault/docs", "outside"].map(|name| base.join(name));
    for (folder, text) in [(&folder, "own"), (&outside, "planted")] {
        std::fs::create_dir_all(folder).unwrap();
        std::fs::write(folder.join("note.md"), text).unwrap();
    }
    let vault = crate::vault::GrantedVault::at(&base.join("vault"));
    let own = std::io::read_to_string(vault.open_file("docs/note.md").unwrap());
    assert_eq!(own.unwrap(), "own");
    let checked = vault.existing("docs/note.md").unwrap();
    std::fs::rename(&folder, base.join("parked")).unwrap();
    std::os::unix::fs::symlink(&outside, &folder).unwrap();
    assert_eq!(std::fs::read_to_string(&checked).unwrap(), "planted");
    assert!(super::scope::open_real_file(&checked).is_err());
}

// This test sets no grants, so the test build's gate answers yes; this pins the path-containment half of the boundary the gate rides on.
// Unix-only: it needs a real symlink; canonicalisation guards both platforms.
#[cfg(unix)]
#[test]
fn a_symlink_that_escapes_the_root_is_refused() {
    use std::os::unix::fs::symlink;
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-scope-symlink");
    let vault = base.join("vault");
    let outside = base.join("outside");
    std::fs::create_dir_all(&vault).unwrap();
    std::fs::create_dir_all(&outside).unwrap();
    std::fs::write(outside.join("secret.txt"), b"secret").unwrap();
    symlink(&outside, vault.join("escape")).unwrap();

    let root = vault.to_string_lossy().to_string();
    std::fs::write(vault.join("inside.md"), b"# ok").unwrap();
    assert!(resolve_existing_inside(&root, "inside.md").is_ok());
    // The same relative path through the symlink canonicalises outside the root
    // and is refused, so a tracked symlink cannot read another directory.
    let err = resolve_existing_inside(&root, "escape/secret.txt").unwrap_err();
    assert!(err.contains("stay inside"), "{err}");
}

#[test]
fn canonical_root_resolves_a_real_directory_and_rejects_a_missing_one() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-scope-canon");
    std::fs::create_dir_all(&base).unwrap();
    assert!(canonical_root(&base.to_string_lossy()).is_ok());
    assert!(canonical_root(&base.join("missing").to_string_lossy()).is_err());
}
