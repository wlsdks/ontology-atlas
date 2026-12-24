use super::save_over::Over;
use super::scope::canonical_root;
#[cfg(not(unix))]
use super::scope::{ensure_inside_canonical, resolve_inside};
use super::write::write_vault_bytes_blocking;
use crate::blocking::run_blocking;
#[cfg(unix)]
use crate::confined_files;
use serde::Serialize;
use std::path::Path;
use std::sync::Mutex;
#[cfg(not(unix))]
use std::{fs, io::Read};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LibraryCollectionsWriteResult {
    written: bool,
    current_content: Option<String>,
}

#[cfg(not(unix))]
fn read_library_collections_file(path: &Path) -> Result<Option<String>, String> {
    let file = match fs::File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.to_string()),
    };
    let mut text = String::new();
    file.take(1024 * 1024 + 1)
        .read_to_string(&mut text)
        .map_err(|error| error.to_string())?;
    if text.len() > 1024 * 1024 {
        return Err("collection preferences exceed the 1 MiB limit".into());
    }
    Ok(Some(text))
}

#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
#[tauri::command(async)]
pub(crate) fn read_library_collections(root_path: String) -> Result<Option<String>, String> {
    crate::blocking::in_place(|| {
        const DIRECTORY: &str = ".ontology-atlas";
        const FILE_NAME: &str = "library-collections.json";
        #[cfg(unix)]
        {
            let root = canonical_root(&root_path)?;
            let root_handle = confined_files::open_absolute_directory_no_follow(&root)?;
            let Some(parent) =
                confined_files::open_relative_directory(&root_handle, Path::new(DIRECTORY))?
            else {
                return Ok(None);
            };
            let file_name = std::ffi::CString::new(FILE_NAME).map_err(|error| error.to_string())?;
            confined_files::read_entry_text(&parent, &file_name)
        }
        #[cfg(not(unix))]
        {
            // The grant first: a path outside every grant learns nothing of what is there.
            canonical_root(&root_path)?;
            // A read must not create the sidecar folder via the write-target resolver.
            let path = resolve_inside(&root_path, &format!("{DIRECTORY}/{FILE_NAME}"))?;
            if !path.exists() {
                return Ok(None);
            }
            let path = ensure_inside_canonical(&root_path, &path)?;
            read_library_collections_file(&path)
        }
    })
}

/// Serialized only within this process; external editors do not share the lock, so the file is
/// checked against `expected_content` right before it is replaced, and a conflict returns the current
/// bytes for the caller to read again.
#[tauri::command]
pub(crate) async fn write_library_collections(
    root_path: String,
    expected_content: Option<String>,
    content: String,
) -> Result<LibraryCollectionsWriteResult, String> {
    run_blocking(move || {
        write_library_collections_blocking(root_path, expected_content.as_ref(), content)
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
    content: String,
) -> Result<LibraryCollectionsWriteResult, String> {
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
        root_path.clone(),
        RELATIVE_PATH.into(),
        content.as_bytes(),
        Some(0o600),
        over,
    );
    match written {
        Ok(()) => Ok(LibraryCollectionsWriteResult {
            written: true,
            current_content: Some(content),
        }),
        Err(refusal) if refusal.starts_with("Vault conflict") => {
            Ok(LibraryCollectionsWriteResult {
                written: false,
                current_content: read_library_collections(root_path)?,
            })
        }
        Err(error) => Err(error),
    }
}

#[cfg(test)]
mod library_collections_write_tests {
    use super::{
        read_library_collections, write_library_collections_blocking as write_library_collections,
    };

    fn vault(label: &str) -> crate::test_folder::TestFolder {
        crate::test_folder::TestFolder::new(&format!("library-collections-{label}"))
    }

    /// A vault without saved constellations is empty, not an error.
    #[test]
    fn read_answers_absent_for_a_vault_that_never_saved_collections() {
        let root = vault("absent");
        let root_path = root.to_string_lossy().to_string();
        assert_eq!(read_library_collections(root_path.clone()).unwrap(), None);
        assert!(
            !root.join(".ontology-atlas").exists(),
            "reading must not create the sidecar folder"
        );
        std::fs::create_dir(root.join(".ontology-atlas")).unwrap();
        std::fs::write(root.join(".ontology-atlas/activity.jsonl"), "{}\n").unwrap();
        assert_eq!(read_library_collections(root_path).unwrap(), None);
        std::fs::remove_dir_all(root).unwrap();
    }

    /// The page names the folder, so a script in it could name the home folder: a folder the
    /// person never opened is refused before anything is made in it.
    #[test]
    fn an_ungranted_folder_is_refused_and_nothing_is_made_in_it() {
        let granted = crate::test_folder::TestFolder::canonical("library-collections-granted");
        let elsewhere = vault("ungranted");
        let scope = crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&*granted));
        let refused =
            write_library_collections(elsewhere.to_string_lossy().to_string(), None, "[]\n".into());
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
        let first = write_library_collections(root_path.clone(), None, "first\n".into()).unwrap();
        assert!(first.written);
        let conflict = write_library_collections(root_path, None, "stale\n".into()).unwrap();
        assert!(!conflict.written);
        assert_eq!(conflict.current_content.as_deref(), Some("first\n"));
        assert_eq!(
            std::fs::read_to_string(root.join(".ontology-atlas/library-collections.json")).unwrap(),
            "first\n"
        );
        std::fs::remove_dir_all(root).unwrap();
    }

    /// A save made from the text on disk lands, and one made from a text that is no longer there
    /// is refused with what another program wrote meanwhile.
    #[test]
    fn a_save_lands_over_the_text_it_was_made_from_and_over_no_other() {
        let root = vault("over-earlier-text");
        let root_path = root.to_string_lossy().to_string();
        let file = root.join(".ontology-atlas/library-collections.json");
        write_library_collections(root_path.clone(), None, "first\n".into()).unwrap();

        let made_from = String::from("first\n");
        let second =
            write_library_collections(root_path.clone(), Some(&made_from), "second\n".into())
                .unwrap();
        assert!(second.written, "a save over the text it was made from");
        assert_eq!(second.current_content.as_deref(), Some("second\n"));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "second\n");

        std::fs::write(&file, "another program's\n").unwrap();
        let made_from = String::from("second\n");
        let refused =
            write_library_collections(root_path, Some(&made_from), "third\n".into()).unwrap();
        assert!(!refused.written, "a save over a text it never saw");
        assert_eq!(
            refused.current_content.as_deref(),
            Some("another program's\n")
        );
        assert_eq!(
            std::fs::read_to_string(&file).unwrap(),
            "another program's\n"
        );
    }

    #[cfg(unix)]
    #[test]
    fn read_rejects_a_nonregular_target_without_waiting_for_a_writer() {
        let root = vault("fifo");
        let sidecar = root.join(".ontology-atlas");
        std::fs::create_dir(&sidecar).unwrap();
        let path = sidecar.join("library-collections.json");
        crate::directory_handles::make_fifo(&path);
        let error = read_library_collections(root.to_string_lossy().to_string()).unwrap_err();
        assert!(error.contains("not a regular file"), "{error}");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn read_and_write_reject_content_beyond_the_preferences_budget() {
        let root = vault("oversize");
        let sidecar = root.join(".ontology-atlas");
        std::fs::create_dir(&sidecar).unwrap();
        std::fs::write(
            sidecar.join("library-collections.json"),
            vec![b'x'; 1024 * 1024 + 1],
        )
        .unwrap();
        let root_path = root.to_string_lossy().to_string();
        assert!(
            read_library_collections(root_path.clone())
                .unwrap_err()
                .contains("1 MiB")
        );
        let Err(write_error) =
            write_library_collections(root_path, None, "x".repeat(1024 * 1024 + 1))
        else {
            panic!("oversized collection preferences were accepted")
        };
        assert!(write_error.contains("1 MiB"));
        std::fs::remove_dir_all(root).unwrap();
    }
}
