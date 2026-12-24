use super::save_over::Over;
use super::scope::canonical_root;
use super::write::write_vault_bytes_blocking;
use crate::blocking::run_blocking;
use std::sync::Mutex;

/// Serialized only within this process; external editors do not share the lock, so the file is
/// checked against `expected_content` right before it is replaced, and the answer is whether it was: a
/// file that changed since is the caller's to read again.
#[tauri::command]
pub(crate) async fn write_library_collections(
    root_path: String,
    expected_content: Option<String>,
    content: String,
) -> Result<bool, String> {
    run_blocking(move || {
        write_library_collections_blocking(root_path, expected_content.as_ref(), &content)
    })
    .await
}

#[expect(
    clippy::disallowed_methods,
    reason = "the vault was granted where its command began"
)]
pub(super) fn write_library_collections_blocking(
    root_path: String,
    expected_content: Option<&String>,
    content: &str,
) -> Result<bool, String> {
    const RELATIVE_PATH: &str = ".ontology-atlas/library-collections.json";

    static WRITE_LOCK: std::sync::OnceLock<Mutex<()>> = std::sync::OnceLock::new();
    let _guard = WRITE_LOCK
        .get_or_init(|| Mutex::new(()))
        .lock()
        .map_err(|_| "library collection write lock is unavailable".to_string())?;
    if content.len() > 1024 * 1024 {
        return Err("library collection preferences exceed the 1 MiB limit".into());
    }
    // The page names the folder: only one the person granted gets a sidecar made in it.
    let root = canonical_root(&root_path)?;
    ::confined_files::VaultSidecar::of_real_path(root)
        .create_folder()
        .map_err(|error| error.to_string())?;
    let over = expected_content.map_or(Over::NewFile, |text| Over::Bytes(text.as_bytes()));
    let written = write_vault_bytes_blocking(
        root_path,
        RELATIVE_PATH.into(),
        content.as_bytes(),
        Some(0o600),
        over,
    );
    match written {
        Ok(()) => Ok(true),
        Err(refusal) if refusal.starts_with("Vault conflict") => Ok(false),
        Err(error) => Err(error),
    }
}

#[cfg(test)]
mod library_collections_write_tests {
    use super::write_library_collections_blocking as write_library_collections;

    fn vault(label: &str) -> crate::test_folder::TestFolder {
        crate::test_folder::TestFolder::new(&format!("library-collections-{label}"))
    }

    /// The page names the folder, so a script in it could name the home folder: a folder the
    /// person never opened is refused before anything is made in it.
    #[test]
    fn an_ungranted_folder_is_refused_and_nothing_is_made_in_it() {
        let granted = crate::test_folder::TestFolder::canonical("library-collections-granted");
        let elsewhere = vault("ungranted");
        let scope = crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&*granted));
        let refused =
            write_library_collections(elsewhere.to_string_lossy().to_string(), None, "[]\n");
        drop(scope);
        let made: Vec<_> = std::fs::read_dir(&*elsewhere)
            .unwrap()
            .flatten()
            .map(|entry| entry.file_name())
            .collect();
        assert!(made.is_empty(), "made in an ungranted folder: {made:?}");
        assert_eq!(refused.err().as_deref(), Some("vault-root-not-granted"));
    }

    #[test]
    fn compare_before_save_preserves_newer_content() {
        let root = vault("conflict");
        let root_path = root.to_string_lossy().to_string();
        let first = write_library_collections(root_path.clone(), None, "first\n").unwrap();
        assert!(first);
        let conflict = write_library_collections(root_path, None, "stale\n").unwrap();
        assert!(!conflict);
        assert_eq!(
            std::fs::read_to_string(root.join(".ontology-atlas/library-collections.json")).unwrap(),
            "first\n"
        );
        std::fs::remove_dir_all(root).unwrap();
    }

    /// A save made from the text on disk lands, and one made from a text that is no longer there
    /// is refused and leaves what another program wrote meanwhile.
    #[test]
    fn a_save_lands_over_the_text_it_was_made_from_and_over_no_other() {
        let root = vault("over-earlier-text");
        let root_path = root.to_string_lossy().to_string();
        let file = root.join(".ontology-atlas/library-collections.json");
        let save = |over: Option<&str>, text: &str| {
            let over = over.map(str::to_owned);
            write_library_collections(root_path.clone(), over.as_ref(), text).unwrap()
        };
        assert!(save(None, "first\n"));
        assert!(
            save(Some("first\n"), "second\n"),
            "over the text it was made from"
        );
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "second\n");

        std::fs::write(&file, "another program's\n").unwrap();
        assert!(
            !save(Some("second\n"), "third\n"),
            "over a text it never saw"
        );
        assert_eq!(
            std::fs::read_to_string(&file).unwrap(),
            "another program's\n"
        );
    }

    #[test]
    fn a_write_is_refused_content_beyond_the_preferences_budget() {
        let root = vault("oversize");
        let root_path = root.to_string_lossy().to_string();
        let Err(write_error) =
            write_library_collections(root_path, None, &"x".repeat(1024 * 1024 + 1))
        else {
            panic!("oversized collection preferences were accepted")
        };
        assert!(write_error.contains("1 MiB"));
        std::fs::remove_dir_all(root).unwrap();
    }
}
