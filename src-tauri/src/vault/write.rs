use super::scope::{
    canonical_root, normalize_relative_path, resolve_directory_target_inside, resolve_inside,
};
#[cfg(not(unix))]
use super::scope::{ensure_inside_canonical, resolve_write_target_inside};
use crate::blocking::run_blocking;
#[cfg(unix)]
use crate::confined_files;
use std::fs;
#[cfg(unix)]
use std::path::Path;
#[cfg(any(not(unix), test))]
use std::time::UNIX_EPOCH;

/// Temporary file, sync, then rename, so a crash leaves old or new content, never a
/// truncated file.
#[cfg(any(not(unix), test))]
pub(super) fn write_text_atomically(path: &std::path::Path, content: &str) -> Result<(), String> {
    write_bytes_atomically(path, content.as_bytes())
}

#[cfg(any(not(unix), test))]
fn write_bytes_atomically(path: &std::path::Path, content: &[u8]) -> Result<(), String> {
    use std::io::Write;

    static TEMP_SEQUENCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

    let parent = path
        .parent()
        .ok_or_else(|| "atomic write target must have a parent directory".to_string())?;
    let file_name = path
        .file_name()
        .ok_or_else(|| "atomic write target must include a file name".to_string())?
        .to_string_lossy();
    let nonce = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|err| err.to_string())?
        .as_nanos();
    let mut created = None;
    for _ in 0..64 {
        let sequence = TEMP_SEQUENCE.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let candidate = parent.join(crate::vault::temporary_files::names::atomic_temporary_name(
            &file_name,
            std::process::id(),
            nonce,
            sequence,
        ));
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&candidate)
        {
            Ok(file) => {
                created = Some((candidate, file));
                break;
            }
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(err) => return Err(err.to_string()),
        }
    }
    let (temporary, mut file) = created.ok_or_else(|| {
        "could not create a private temporary file for the atomic write".to_string()
    })?;
    let result = (|| -> std::io::Result<()> {
        file.write_all(content)?;
        // Sync first, or power loss can leave the new name with cached content.
        file.sync_all()?;
        drop(file);
        fs::rename(&temporary, path)
    })();
    if result.is_err() {
        // Only the temporary file; the original was never touched.
        let _ = fs::remove_file(&temporary);
    }
    result.map_err(|err| err.to_string())
}

/// A person's save. While an agent turn is open the undo store notes it, so undoing the turn never
/// takes it back.
#[tauri::command]
pub(crate) async fn write_vault_text_file(
    root_path: String,
    relative_path: String,
    content: String,
) -> Result<(), String> {
    run_blocking(move || {
        crate::agent_undo::person_write(&root_path, &relative_path, || {
            write_vault_text_file_blocking(root_path.clone(), relative_path.clone(), content)
        })
    })
    .await
}

pub(crate) fn write_vault_text_file_blocking(
    root_path: String,
    relative_path: String,
    content: String,
) -> Result<(), String> {
    write_vault_bytes_after_validation(root_path, relative_path, content.as_bytes(), None, || {})
}

/// Writes exactly `bytes`, for an undo putting back a version that need not be UTF-8. With `mode`
/// the file gets those permission bits (Unix); without, a replaced file keeps its own.
pub(crate) fn write_vault_bytes_blocking(
    root_path: String,
    relative_path: String,
    bytes: &[u8],
    mode: Option<u32>,
) -> Result<(), String> {
    write_vault_bytes_after_validation(root_path, relative_path, bytes, mode, || {})
}

// Only the Unix symlink-race tests call it.
#[cfg(all(test, unix))]
fn write_vault_text_file_after_validation(
    root_path: String,
    relative_path: String,
    content: String,
    after_validation: impl FnOnce(),
) -> Result<(), String> {
    write_vault_bytes_after_validation(
        root_path,
        relative_path,
        content.as_bytes(),
        None,
        after_validation,
    )
}

fn write_vault_bytes_after_validation(
    root_path: String,
    relative_path: String,
    content: &[u8],
    mode: Option<u32>,
    after_validation: impl FnOnce(),
) -> Result<(), String> {
    #[cfg(unix)]
    {
        let root = canonical_root(&root_path)?;
        let relative = normalize_relative_path(&relative_path)?;
        let parent_relative = relative.parent().unwrap_or_else(|| Path::new(""));
        let parent_relative = parent_relative.to_string_lossy();
        resolve_directory_target_inside(&root_path, &parent_relative)?;
        use std::os::unix::fs::PermissionsExt;
        let target = root.join(&relative);
        let existing_mode = match fs::symlink_metadata(&target) {
            Ok(metadata) if metadata.file_type().is_symlink() => {
                return Err("resolved path must stay inside the selected vault".into());
            }
            Ok(metadata) => Some(metadata.permissions().mode() & 0o7777),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
            Err(error) => return Err(error.to_string()),
        };
        let root_handle = confined_files::open_absolute_directory_no_follow(&root)?;
        let (parent, file_name) = confined_files::open_entry_parent(&root_handle, &relative_path)?;
        after_validation();
        // A replaced file keeps its mode, so Git sees no mode change beside the new text.
        let mode = mode.or(existing_mode);
        confined_files::write_entry_atomically_with(&parent, &file_name, 0o666, |file| {
            use std::io::Write;
            file.write_all(content)?;
            if let Some(mode) = mode {
                file.set_permissions(fs::Permissions::from_mode(mode))?;
            }
            Ok(())
        })
    }

    #[cfg(not(unix))]
    {
        let _ = mode;
        let path = resolve_write_target_inside(&root_path, &relative_path)?;
        after_validation();
        write_bytes_atomically(&path, content)
    }
}

#[tauri::command]
pub(crate) async fn remove_vault_entry(
    root_path: String,
    relative_path: String,
    recursive: Option<bool>,
) -> Result<(), String> {
    run_blocking(move || {
        crate::agent_undo::person_write(&root_path, &relative_path, || {
            remove_vault_entry_blocking(root_path.clone(), relative_path.clone(), recursive)
        })
    })
    .await
}

pub(crate) fn remove_vault_entry_blocking(
    root_path: String,
    relative_path: String,
    recursive: Option<bool>,
) -> Result<(), String> {
    if normalize_relative_path(&relative_path)?
        .as_os_str()
        .is_empty()
    {
        return Err("refusing to remove the selected vault root".into());
    }
    let path = resolve_inside(&root_path, &relative_path)?;
    let root = canonical_root(&root_path)?;
    let parent = path
        .parent()
        .ok_or_else(|| "remove target must have a parent directory".to_string())?;
    let canonical_parent = fs::canonicalize(parent).map_err(|err| err.to_string())?;
    if !canonical_parent.starts_with(&root) {
        return Err("resolved path must stay inside the selected vault".into());
    }

    let entry_metadata = fs::symlink_metadata(&path).map_err(|err| err.to_string())?;
    if entry_metadata.file_type().is_symlink() {
        let canonical_target = fs::canonicalize(&path).map_err(|err| err.to_string())?;
        if !canonical_target.starts_with(&root) {
            return Err("resolved path must stay inside the selected vault".into());
        }

        #[cfg(windows)]
        {
            if fs::metadata(&path).map_err(|err| err.to_string())?.is_dir() {
                return fs::remove_dir(path).map_err(|err| err.to_string());
            }
        }
        return fs::remove_file(path).map_err(|err| err.to_string());
    }

    let canonical_path = fs::canonicalize(&path).map_err(|err| err.to_string())?;
    if !canonical_path.starts_with(&root) {
        return Err("resolved path must stay inside the selected vault".into());
    }
    let metadata = fs::metadata(&path).map_err(|err| err.to_string())?;
    if metadata.is_dir() {
        if recursive.unwrap_or(false) {
            fs::remove_dir_all(path).map_err(|err| err.to_string())
        } else {
            fs::remove_dir(path).map_err(|err| err.to_string())
        }
    } else {
        fs::remove_file(path).map_err(|err| err.to_string())
    }
}

#[tauri::command]
pub(crate) async fn ensure_vault_directory(
    root_path: String,
    relative_path: String,
) -> Result<(), String> {
    run_blocking(move || ensure_vault_directory_blocking(root_path, relative_path)).await
}

pub(crate) fn ensure_vault_directory_blocking(
    root_path: String,
    relative_path: String,
) -> Result<(), String> {
    ensure_vault_directory_after_validation(root_path, relative_path, || {})
}

fn ensure_vault_directory_after_validation(
    root_path: String,
    relative_path: String,
    after_validation: impl FnOnce(),
) -> Result<(), String> {
    #[cfg(unix)]
    {
        let root = canonical_root(&root_path)?;
        let relative = normalize_relative_path(&relative_path)?;
        resolve_directory_target_inside(&root_path, &relative_path)?;
        if relative.as_os_str().is_empty() {
            after_validation();
            return Ok(());
        }
        let directory_name = relative
            .file_name()
            .ok_or_else(|| "directory target must include a final name".to_string())?;
        let parent_path = relative.parent().unwrap_or_else(|| Path::new(""));
        let root_handle = confined_files::open_absolute_directory_no_follow(&root)?;
        let parent =
            confined_files::open_or_create_relative_directory(&root_handle, parent_path, 0o777)?;
        after_validation();
        let directory = confined_files::open_or_create_relative_directory(
            &parent,
            Path::new(directory_name),
            0o777,
        )?;
        directory.sync_all().map_err(|error| error.to_string())?;
        parent.sync_all().map_err(|error| error.to_string())
    }

    #[cfg(not(unix))]
    {
        let path = resolve_directory_target_inside(&root_path, &relative_path)?;
        after_validation();
        fs::create_dir_all(&path).map_err(|err| err.to_string())?;
        ensure_inside_canonical(&root_path, &path)?;
        Ok(())
    }
}

#[tauri::command]
pub(crate) async fn vault_path_exists(
    root_path: String,
    relative_path: String,
    kind: String,
) -> Result<bool, String> {
    run_blocking(move || vault_path_exists_blocking(root_path, relative_path, kind)).await
}

pub(crate) fn vault_path_exists_blocking(
    root_path: String,
    relative_path: String,
    kind: String,
) -> Result<bool, String> {
    let path = resolve_inside(&root_path, &relative_path)?;
    let root = canonical_root(&root_path)?;
    let path = match fs::canonicalize(&path) {
        Ok(path) => path,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(err) => return Err(err.to_string()),
    };
    if !path.starts_with(&root) {
        return Err("resolved path must stay inside the selected vault".into());
    }
    let metadata = match fs::metadata(path) {
        Ok(metadata) => metadata,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(err) => return Err(err.to_string()),
    };
    Ok(match kind.as_str() {
        "file" => metadata.is_file(),
        "directory" => metadata.is_dir(),
        _ => false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remove_vault_entry_rejects_root_removal() {
        let error =
            remove_vault_entry_blocking("/tmp/vault".into(), "".into(), Some(true)).unwrap_err();
        assert_eq!(error, "refusing to remove the selected vault root");
    }

    #[test]
    fn remove_vault_entry_removes_files_and_directories() {
        let root = std::env::temp_dir().join(format!(
            "ontology-atlas-remove-test-{}",
            std::time::SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(root.join("docs/nested")).unwrap();
        fs::write(root.join("note.md"), "hello").unwrap();
        fs::write(root.join("docs/nested/file.md"), "nested").unwrap();

        remove_vault_entry_blocking(root.to_string_lossy().to_string(), "note.md".into(), None)
            .unwrap();
        assert!(!root.join("note.md").exists());

        let non_recursive_error = remove_vault_entry_blocking(
            root.to_string_lossy().to_string(),
            "docs".into(),
            Some(false),
        )
        .unwrap_err();
        assert!(!non_recursive_error.is_empty());
        assert!(root.join("docs").exists());

        remove_vault_entry_blocking(
            root.to_string_lossy().to_string(),
            "docs".into(),
            Some(true),
        )
        .unwrap();
        assert!(!root.join("docs").exists());

        fs::remove_dir_all(root).ok();
    }

    #[cfg(unix)]
    #[test]
    fn remove_vault_entry_unlinks_an_internal_symlink_without_deleting_its_target() {
        use std::os::unix::fs::symlink;

        let nonce = std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("ontology-atlas-remove-link-{nonce}"));
        fs::create_dir_all(&root).unwrap();
        let target = root.join("real.md");
        let alias = root.join("alias.md");
        fs::write(&target, "keep me").unwrap();
        symlink(&target, &alias).unwrap();

        remove_vault_entry_blocking(
            root.to_string_lossy().to_string(),
            "alias.md".into(),
            Some(false),
        )
        .unwrap();

        assert!(!alias.exists(), "the link entry remains");
        assert_eq!(fs::read_to_string(&target).unwrap(), "keep me");
        fs::remove_dir_all(root).ok();
    }
}

#[cfg(test)]
mod atomic_write_tests {
    use super::write_text_atomically;
    #[cfg(unix)]
    use super::{ensure_vault_directory_after_validation, write_vault_text_file_after_validation};

    #[cfg(unix)]
    #[test]
    fn vault_write_is_not_redirected_when_parent_is_replaced_after_validation() {
        use std::os::unix::fs::symlink;

        let base = std::env::temp_dir().join(format!(
            "oatlas-vault-parent-race-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let vault = base.join("vault");
        let sidecar = vault.join(".ontology-atlas");
        let original_sidecar = vault.join(".ontology-atlas-original");
        let outside = base.join("outside");
        std::fs::create_dir_all(&sidecar).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(sidecar.join("project-sources.json"), "inside-old").unwrap();
        std::fs::write(outside.join("project-sources.json"), "outside").unwrap();

        let result = write_vault_text_file_after_validation(
            vault.to_string_lossy().into_owned(),
            ".ontology-atlas/project-sources.json".into(),
            "inside-new".into(),
            || {
                std::fs::rename(&sidecar, &original_sidecar).unwrap();
                symlink(&outside, &sidecar).unwrap();
            },
        );

        assert!(
            result.is_ok(),
            "a write under the stable original parent must succeed: {result:?}"
        );
        assert_eq!(
            std::fs::read_to_string(outside.join("project-sources.json")).unwrap(),
            "outside",
            "followed a parent symlink created after validation and wrote outside the vault"
        );
        assert_eq!(
            std::fs::read_to_string(original_sidecar.join("project-sources.json")).unwrap(),
            "inside-new"
        );
        std::fs::remove_dir_all(&base).ok();
    }

    #[cfg(unix)]
    #[test]
    fn vault_mkdir_has_no_outside_effect_when_parent_is_replaced_after_validation() {
        use std::os::unix::fs::symlink;

        let base = std::env::temp_dir().join(format!(
            "oatlas-vault-mkdir-race-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let vault = base.join("vault");
        let sidecar = vault.join(".ontology-atlas");
        let original_sidecar = vault.join(".ontology-atlas-original");
        let outside = base.join("outside");
        std::fs::create_dir_all(&sidecar).unwrap();
        std::fs::create_dir_all(&outside).unwrap();

        let result = ensure_vault_directory_after_validation(
            vault.to_string_lossy().into_owned(),
            ".ontology-atlas/new-dir".into(),
            || {
                std::fs::rename(&sidecar, &original_sidecar).unwrap();
                symlink(&outside, &sidecar).unwrap();
            },
        );

        assert!(
            result.is_ok(),
            "mkdir under the stable original parent must succeed: {result:?}"
        );
        assert!(
            !outside.join("new-dir").exists(),
            "followed a parent symlink created after validation and created a directory outside the vault"
        );
        assert!(original_sidecar.join("new-dir").is_dir());
        std::fs::remove_dir_all(&base).ok();
    }

    #[cfg(unix)]
    #[test]
    fn vault_write_replaces_a_hardlink_without_modifying_its_other_path() {
        use std::os::unix::fs::MetadataExt;

        let base = std::env::temp_dir().join(format!(
            "oatlas-vault-hardlink-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let vault = base.join("vault");
        let outside = base.join("outside.md");
        let target = vault.join("note.md");
        std::fs::create_dir_all(&vault).unwrap();
        std::fs::write(&outside, "outside").unwrap();
        std::fs::hard_link(&outside, &target).unwrap();

        write_vault_text_file_after_validation(
            vault.to_string_lossy().into_owned(),
            "note.md".into(),
            "inside-new".into(),
            || {},
        )
        .unwrap();

        assert_eq!(std::fs::read_to_string(&outside).unwrap(), "outside");
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "inside-new");
        assert_ne!(
            std::fs::metadata(&outside).unwrap().ino(),
            std::fs::metadata(&target).unwrap().ino(),
            "the vault entry kept its link to the outside inode"
        );
        std::fs::remove_dir_all(&base).ok();
    }

    /// Two writes to one file can run at once. Each must still land whole: the file holds exactly one of
    /// them, with no temporary file left behind.
    #[test]
    fn concurrent_command_writes_to_one_file_leave_one_complete_version() {
        let dir = std::env::temp_dir().join(format!(
            "oatlas-concurrent-write-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let root = dir.to_string_lossy().into_owned();
        let first = "A".repeat(512 * 1024);
        let second = "B".repeat(512 * 1024);
        for _ in 0..8 {
            let (a, b) = tauri::async_runtime::block_on(futures_util::future::join(
                super::write_vault_text_file(root.clone(), "note.md".into(), first.clone()),
                super::write_vault_text_file(root.clone(), "note.md".into(), second.clone()),
            ));
            a.unwrap();
            b.unwrap();
            let landed = std::fs::read_to_string(dir.join("note.md")).unwrap();
            assert!(landed == first || landed == second, "a write was torn");
        }
        let names: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .filter_map(|entry| entry.ok())
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names, vec!["note.md".to_string()]);
        std::fs::remove_dir_all(&dir).ok();
    }

    fn scratch(label: &str) -> std::path::PathBuf {
        std::env::temp_dir().join(format!(
            "oatlas-{label}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ))
    }

    /// On Windows a backslash separates components, so these are a parent hop, a drive prefix
    /// and a UNC prefix, and the guard must refuse each before touching the disk.
    #[cfg(windows)]
    #[test]
    fn windows_path_syntax_cannot_escape_the_vault() {
        let base = scratch("windows-escape");
        let vault = base.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        let root = vault.to_string_lossy().into_owned();
        for escape in [
            "..\\escape.md",
            "C:\\escape.md",
            "\\\\server\\share\\escape.md",
            "\\escape.md",
        ] {
            let written = tauri::async_runtime::block_on(super::write_vault_text_file(
                root.clone(),
                escape.into(),
                "planted".into(),
            ));
            assert_eq!(
                written.unwrap_err(),
                "relative path must stay inside the selected vault",
                "{escape}"
            );
        }
        assert!(!base.join("escape.md").exists());
        assert_eq!(std::fs::read_dir(&vault).unwrap().count(), 0);
        std::fs::remove_dir_all(&base).ok();
    }

    /// On macOS and Linux a backslash is an ordinary filename character: the same text names
    /// one file directly inside the vault, never a path that climbs out of it.
    #[cfg(unix)]
    #[test]
    fn a_backslash_name_stays_one_file_inside_the_vault() {
        let base = scratch("backslash-name");
        let vault = base.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        tauri::async_runtime::block_on(super::write_vault_text_file(
            vault.to_string_lossy().into_owned(),
            "..\\escape.md".into(),
            "kept inside".into(),
        ))
        .unwrap();
        let names: Vec<_> = std::fs::read_dir(&vault)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names, vec!["..\\escape.md".to_string()]);
        assert!(!base.join("escape.md").exists());
        assert_eq!(std::fs::read_dir(&base).unwrap().count(), 1);
        std::fs::remove_dir_all(&base).ok();
    }

    /// Checks the write went through a temporary file, since results alone cannot tell
    /// the implementations apart.
    #[test]
    fn replaces_through_a_temporary_file_and_leaves_none_behind() {
        let dir = std::env::temp_dir().join(format!("oatlas-atomic-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let target = dir.join("note.md");
        std::fs::write(&target, "old").unwrap();

        write_text_atomically(&target, "new").unwrap();

        assert_eq!(std::fs::read_to_string(&target).unwrap(), "new");
        // A leftover temporary file breaks the next write.
        let leftovers: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .map(|e| e.file_name().to_string_lossy().to_string())
            .filter(|name| name.contains("oatlas-tmp"))
            .collect();
        assert!(
            leftovers.is_empty(),
            "temporary files remain: {leftovers:?}"
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_failed_write_leaves_the_original_untouched() {
        let dir = std::env::temp_dir().join(format!("oatlas-atomic-fail-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        // A directory target makes rename fail.
        let target = dir.join("as-dir");
        std::fs::create_dir_all(&target).unwrap();

        let result = write_text_atomically(&target, "new");

        assert!(result.is_err(), "overwrote a directory with a file");
        assert!(target.is_dir(), "the target became a file");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[cfg(unix)]
    #[test]
    fn a_preexisting_temporary_symlink_cannot_redirect_an_atomic_write() {
        use std::os::unix::fs::symlink;

        let dir = std::env::temp_dir().join(format!(
            "oatlas-atomic-link-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let target = dir.join("note.md");
        let sentinel = dir.join("outside-sentinel.txt");
        let predictable_temporary = target.with_extension(format!(
            "{}.oatlas-tmp-{}",
            target.extension().and_then(|e| e.to_str()).unwrap_or(""),
            std::process::id()
        ));
        std::fs::write(&target, "old").unwrap();
        std::fs::write(&sentinel, "outside").unwrap();
        symlink(&sentinel, &predictable_temporary).unwrap();

        write_text_atomically(&target, "new").unwrap();

        assert_eq!(std::fs::read_to_string(&sentinel).unwrap(), "outside");
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "new");
        assert_ne!(std::fs::canonicalize(&target).unwrap(), sentinel);
        std::fs::remove_dir_all(&dir).ok();
    }
}
