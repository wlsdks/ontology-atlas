#[cfg(test)]
pub(crate) mod another_writer;
pub(crate) mod asked_vault;
pub(crate) mod create;
pub(crate) mod document_answers;
pub(crate) mod edit;
pub(crate) mod for_you;
pub(crate) mod grants;
pub(crate) mod history_stamp;
pub(crate) mod index;
pub(crate) mod last_place;
pub(crate) mod library_collections;
pub(crate) mod location;
pub(crate) mod map_analysis_record;
pub(crate) mod note_texts;
pub(crate) mod opened_project;
pub(crate) mod operations;
pub(crate) mod project_binding;
pub(crate) mod read;
pub(crate) mod reads;
pub(crate) mod recorded_unknowns;
mod remove_entry;
pub(crate) mod save_over;
pub(crate) mod scope;
pub(crate) mod temporary_files;
pub(crate) mod undo_store;
pub(crate) mod vectors;
pub(crate) mod walk;
pub(crate) mod watch;
pub(crate) mod write;

#[cfg(test)]
mod vault_scope_tests {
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
}
