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
#[cfg(test)]
use std::time::UNIX_EPOCH;

/// Temporary file, sync, then rename, so a crash leaves old or new content, never a
/// truncated file.
#[cfg(any(not(unix), test))]
pub(super) fn write_text_atomically(path: &std::path::Path, content: &str) -> Result<(), String> {
    let flush = ::confined_files::write_file_durably(path, content.as_bytes())
        .map_err(|err| err.to_string())?;
    log_failed_folder_flush(path, flush);
    Ok(())
}

/// The rename already published the file, so a failed folder flush is a log line, not a failed
/// write: the person would otherwise be told a save failed that landed.
#[cfg(any(not(unix), test))]
fn log_failed_folder_flush(path: &std::path::Path, flush: ::confined_files::FolderFlush) {
    if let ::confined_files::FolderFlush::Failed(error) = flush {
        log::warn!(
            "wrote {} but could not flush its folder: {error}",
            path.display()
        );
    }
}

/// The answer a save gets when the file is no longer the version it was made from: the crate's
/// `VaultConflict`, the words the WebView turns into its conflict error.
fn changed_on_disk(relative_path: &str, expected: Option<f64>, current: Option<i128>) -> String {
    ::confined_files::VaultConflict {
        slug: relative_path.to_string(),
        expected_modified: expected.map(::confined_files::ModifiedTime::from_milliseconds),
        current_modified: current.map(|milliseconds| {
            ::confined_files::ModifiedTime::from_milliseconds(milliseconds as f64)
        }),
    }
    .to_string()
}

/// Whether the file now there is the version read: its modification time in whole milliseconds,
/// as the read returned it. A file gone since is a change too.
fn is_the_version_read(expected: f64, current: Option<i128>) -> bool {
    current == Some(expected.floor() as i128)
}

/// A file a person or a tool marked read-only is refused, not replaced: the rename would put a
/// new file under the name without asking the old one. The words carry the system's
/// `Permission denied`, which the WebView reads as a permission failure.
fn read_only_refusal(relative_path: &str, error: std::io::Error) -> String {
    format!("{relative_path} is read-only, so it was not replaced: {error}")
}

#[cfg(unix)]
mod unix_checks {
    use crate::directory_handles::EntryFacts;
    use rustix::fs::{Access, AtFlags};
    use std::ffi::CStr;
    use std::io;

    /// `access(W_OK)` on the entry, as the MCP writer asks: the kernel answers for mode bits, an
    /// access list and a read-only mount alike. `Ok` for an entry that does not exist yet.
    pub(super) fn check_writable(parent: &std::fs::File, name: &CStr) -> io::Result<()> {
        match rustix::fs::accessat(parent, name, Access::WRITE_OK, AtFlags::empty()) {
            Ok(()) | Err(rustix::io::Errno::NOENT) => Ok(()),
            Err(error) => Err(error.into()),
        }
    }

    /// The entry's facts, `None` when nothing is there.
    pub(super) fn entry_at(parent: &std::fs::File, name: &CStr) -> io::Result<Option<EntryFacts>> {
        match crate::directory_handles::entry_facts_at(parent, name) {
            Ok(facts) => Ok(Some(facts)),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error),
        }
    }

    /// The modification time in whole milliseconds.
    pub(super) fn whole_milliseconds(facts: &EntryFacts) -> i128 {
        i128::from(facts.modified_seconds) * 1000
            + i128::from(facts.modified_nanoseconds).div_euclid(1_000_000)
    }

    /// The facts of the file at the name, taken from the open file after it was read, when it is
    /// a plain file holding exactly `expected`; `None` when nothing is there, a link, a folder or
    /// another text. Opened without following a link.
    pub(super) fn facts_of_file_holding(
        parent: &std::fs::File,
        name: &CStr,
        expected: &[u8],
    ) -> io::Result<Option<EntryFacts>> {
        use crate::directory_handles::{Refusal, open_file_at, open_file_facts};
        match open_file_at(parent, name) {
            Ok(file) if super::file_holds_bytes(&file, expected)? => {
                open_file_facts(&file).map(Some)
            }
            Ok(_) | Err((Refusal::Missing | Refusal::Link | Refusal::NotAFolder, _)) => Ok(None),
            Err((_, error)) => Err(error),
        }
    }
}

/// Whether the open `file` is a plain file holding exactly the bytes `expected`, compared byte for
/// byte. Reads one byte past it at most, so a longer file is told apart without reading it whole.
#[cfg(any(unix, windows))]
fn file_holds_bytes(file: &fs::File, expected: &[u8]) -> std::io::Result<bool> {
    use std::io::Read;
    #[cfg(test)]
    after_the_byte_check_opens();
    if !file.metadata()?.is_file() {
        return Ok(false);
    }
    let mut held = Vec::with_capacity(expected.len() + 1);
    file.take(expected.len() as u64 + 1)
        .read_to_end(&mut held)?;
    Ok(held == expected)
}

#[cfg(test)]
thread_local! {
    /// A test's change made once the byte check has opened the file and before it reads it.
    static AFTER_THE_BYTE_CHECK_OPENS: std::cell::Cell<Option<Box<dyn FnOnce()>>> =
        const { std::cell::Cell::new(None) };
}

#[cfg(test)]
fn after_the_byte_check_opens() {
    if let Some(change) = AFTER_THE_BYTE_CHECK_OPENS.take() {
        change();
    }
}

#[cfg(windows)]
mod windows_checks {
    use std::io;
    use std::path::Path;

    /// The read-only attribute, which is all Windows offers to ask without opening the file.
    /// `Ok` for a file that does not exist yet.
    pub(super) fn check_writable(path: &Path) -> io::Result<()> {
        match std::fs::symlink_metadata(path) {
            Ok(metadata) if !metadata.is_dir() && metadata.permissions().readonly() => {
                Err(io::Error::from(io::ErrorKind::PermissionDenied))
            }
            Ok(_) => Ok(()),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error),
        }
    }

    pub(super) fn modified_whole_milliseconds(path: &Path) -> io::Result<Option<i128>> {
        match std::fs::symlink_metadata(path) {
            Ok(metadata) => Ok(Some(crate::vault::read::whole_milliseconds_since_epoch(
                metadata.modified()?,
            ))),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error),
        }
    }

    /// Whether `path` is a plain file holding exactly `expected`; nothing there, a link or a
    /// folder holds nothing. The entry is opened as itself (`FILE_FLAG_OPEN_REPARSE_POINT`), so a
    /// link swapped in is never followed and its handle's facts refuse it; a folder opens
    /// (`FILE_FLAG_BACKUP_SEMANTICS`) and is refused the same way. The bytes read count only while
    /// the name still shows the open file's write time and size: another file renamed over it
    /// during the read would otherwise be replaced unread.
    pub(super) fn holds_bytes(path: &Path, expected: &[u8]) -> io::Result<bool> {
        use std::os::windows::fs::OpenOptionsExt;
        use windows_sys::Win32::Storage::FileSystem::{
            FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
        };
        let opened = std::fs::OpenOptions::new()
            .read(true)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS)
            .open(path);
        let file = match opened {
            Ok(file) => file,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
            Err(error) => return Err(error),
        };
        if !super::file_holds_bytes(&file, expected)? {
            return Ok(false);
        }
        let held = file.metadata()?;
        let named = match std::fs::symlink_metadata(path) {
            Ok(named) => named,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
            Err(error) => return Err(error),
        };
        Ok(named.is_file() && named.modified()? == held.modified()? && named.len() == held.len())
    }
}

/// A person's save. While an agent turn is open the undo store notes it, so undoing the turn never
/// takes it back.
///
/// `expected_text` is the text the save was made from, the WebView's last read or save of the
/// file: when the file's exact bytes at the moment of the rename are not that text's, nothing is
/// written and the answer is the conflict the WebView reports. An edit inside the clock's grain
/// keeps the file's time but never its bytes. `expected_last_modified` is the `lastModified` of a
/// read whose bytes are not UTF-8, which no text can carry; it is checked the same way. Without
/// either the file is replaced unchecked. `create_new` makes a new file and refuses with the same
/// conflict when one has appeared at the name since the caller saw it free.
#[tauri::command]
pub(crate) async fn write_vault_text_file(
    root_path: String,
    relative_path: String,
    content: String,
    expected_text: Option<String>,
    expected_last_modified: Option<f64>,
    create_new: Option<bool>,
) -> Result<(), String> {
    run_blocking(move || {
        crate::agent_undo::person_write(&root_path, &relative_path, || {
            write_vault_bytes_after_validation(
                root_path.clone(),
                relative_path.clone(),
                content.as_bytes(),
                WriteChecks {
                    expected_last_modified,
                    expected_bytes: expected_text.as_deref().map(str::as_bytes),
                    create_new: create_new.unwrap_or(false),
                    ..WriteChecks::default()
                },
                || {},
            )
        })
    })
    .await
}

/// A person's save of a write made from `expected_text`, refused unless the file's bytes are
/// exactly that text's at the moment of the rename: exact bytes, not `confined_files`' lossy UTF-8
/// comparison. A caller that kept the text it read asks this rather than give a time: an edit
/// inside the clock's grain keeps the file's time but never its bytes.
pub(crate) async fn write_vault_text_file_over(
    root_path: String,
    relative_path: String,
    content: String,
    expected_text: String,
) -> Result<(), String> {
    write_vault_text_file(
        root_path,
        relative_path,
        content,
        Some(expected_text),
        None,
        None,
    )
    .await
}

pub(crate) fn write_vault_text_file_blocking(
    root_path: String,
    relative_path: String,
    content: String,
) -> Result<(), String> {
    write_vault_bytes_after_validation(
        root_path,
        relative_path,
        content.as_bytes(),
        WriteChecks::default(),
        || {},
    )
}

/// Writes exactly `bytes`, for an undo putting back a version that need not be UTF-8. With `mode`
/// the file gets those permission bits (Unix); without, a replaced file keeps its own. The write is
/// refused unless the file holds exactly `replaces` at the moment of the rename, or, with `None`,
/// nothing has its name.
pub(crate) fn write_vault_bytes_blocking(
    root_path: String,
    relative_path: String,
    bytes: &[u8],
    mode: Option<u32>,
    replaces: Option<&[u8]>,
) -> Result<(), String> {
    write_vault_bytes_after_validation(
        root_path,
        relative_path,
        bytes,
        WriteChecks {
            mode,
            expected_bytes: replaces,
            create_new: replaces.is_none(),
            ..WriteChecks::default()
        },
        || {},
    )
}

/// What a write is told beside the bytes.
#[derive(Debug, Default, Clone, Copy)]
struct WriteChecks<'a> {
    /// Unix permission bits for the new file; without, a replaced file keeps its own.
    mode: Option<u32>,
    /// The `lastModified` the file must still have when the new one is renamed over it.
    expected_last_modified: Option<f64>,
    /// The exact bytes the file must still hold when the new one is renamed over it, compared
    /// byte for byte, never decoded.
    expected_bytes: Option<&'a [u8]>,
    /// Nothing may be at the name when the new file is renamed there.
    create_new: bool,
}

impl WriteChecks<'_> {
    fn checks_the_file(&self) -> bool {
        self.expected_last_modified.is_some() || self.expected_bytes.is_some() || self.create_new
    }
}

// The race tests park a change after the path checks.
#[cfg(test)]
fn write_vault_text_file_after_validation(
    root_path: String,
    relative_path: String,
    content: String,
    expected_last_modified: Option<f64>,
    after_validation: impl FnOnce(),
) -> Result<(), String> {
    write_vault_bytes_after_validation(
        root_path,
        relative_path,
        content.as_bytes(),
        WriteChecks {
            expected_last_modified,
            ..WriteChecks::default()
        },
        after_validation,
    )
}

fn write_vault_bytes_after_validation(
    root_path: String,
    relative_path: String,
    content: &[u8],
    checks: WriteChecks,
    after_validation: impl FnOnce(),
) -> Result<(), String> {
    // Set by the check right before the rename, so the answer is the conflict and not the
    // writer's generic "could not replace".
    let conflict = std::cell::Cell::new(None);
    // `current` is the file's time now, `None` when nothing is at the name; `holds_expected`
    // whether it holds the expected bytes, true when no bytes are expected.
    let still_the_version_read =
        |current: Option<i128>, holds_expected: bool| -> std::io::Result<()> {
            let same_time = checks
                .expected_last_modified
                .is_none_or(|expected| is_the_version_read(expected, current));
            let name_free = !checks.create_new || current.is_none();
            if same_time && holds_expected && name_free {
                return Ok(());
            }
            conflict.set(Some(changed_on_disk(
                &relative_path,
                checks.expected_last_modified,
                current,
            )));
            Err(std::io::Error::other(
                "the file changed on disk since it was read",
            ))
        };

    #[cfg(unix)]
    let written = {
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
        unix_checks::check_writable(&parent, &file_name)
            .map_err(|error| read_only_refusal(&relative_path, error))?;
        // A replaced file keeps its mode, so Git sees no mode change beside the new text.
        let mode = checks.mode.or(existing_mode);
        confined_files::write_entry_atomically_with_guard(
            &parent,
            &file_name,
            0o666,
            |file| {
                use std::io::Write;
                file.write_all(content)?;
                if let Some(mode) = mode {
                    file.set_permissions(fs::Permissions::from_mode(mode))?;
                }
                Ok(())
            },
            || {
                if !checks.checks_the_file() {
                    return Ok(());
                }
                let read = checks
                    .expected_bytes
                    .map(|expected| {
                        unix_checks::facts_of_file_holding(&parent, &file_name, expected)
                    })
                    .transpose()?;
                // Stat after the read: the bytes read are the name's only while the name still
                // holds the file read, unchanged since, not one renamed over it in between.
                let named = unix_checks::entry_at(&parent, &file_name)?;
                let holds_expected = read.is_none_or(|held| held.is_some() && held == named);
                still_the_version_read(
                    named.as_ref().map(unix_checks::whole_milliseconds),
                    holds_expected,
                )
            },
        )
    };

    #[cfg(not(unix))]
    let written = {
        let _ = checks.mode;
        let path = resolve_write_target_inside(&root_path, &relative_path)?;
        after_validation();
        #[cfg(windows)]
        windows_checks::check_writable(&path)
            .map_err(|error| read_only_refusal(&relative_path, error))?;
        ::confined_files::write_file_durably_with(
            &path,
            |file| {
                use std::io::Write;
                file.write_all(content)
            },
            || {
                if !checks.checks_the_file() {
                    return Ok(());
                }
                #[cfg(windows)]
                let (current, holds_expected) = (
                    windows_checks::modified_whole_milliseconds(&path)?,
                    match checks.expected_bytes {
                        Some(expected) => windows_checks::holds_bytes(&path, expected)?,
                        None => true,
                    },
                );
                #[cfg(not(windows))]
                let (current, holds_expected) = (None, checks.expected_bytes.is_none());
                still_the_version_read(current, holds_expected)
            },
        )
        .map(|flush| log_failed_folder_flush(&path, flush))
        .map_err(|error| error.to_string())
    };

    match conflict.take() {
        Some(conflict) => Err(conflict),
        None => written,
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
    remove_vault_entry_after_validation(root_path, relative_path, recursive, || {})
}

fn remove_vault_entry_after_validation(
    root_path: String,
    relative_path: String,
    recursive: Option<bool>,
    after_validation: impl FnOnce(),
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
    let name = path
        .file_name()
        .ok_or_else(|| "remove target must include a final name".to_string())?;
    let canonical_parent = fs::canonicalize(parent).map_err(|err| err.to_string())?;
    // The parent's real path below the root: the removal opens each of its folders from the
    // root without following a link, so a link inside the vault still works and a folder swapped
    // for one after this check cannot send the removal elsewhere.
    let parent_relative = canonical_parent
        .strip_prefix(&root)
        .map_err(|_| String::from("resolved path must stay inside the selected vault"))?
        .to_path_buf();

    let entry_metadata = fs::symlink_metadata(&path).map_err(|err| err.to_string())?;
    if entry_metadata.file_type().is_symlink() {
        let canonical_target = fs::canonicalize(&path).map_err(|err| err.to_string())?;
        if !canonical_target.starts_with(&root) {
            return Err("resolved path must stay inside the selected vault".into());
        }
    }
    after_validation();
    super::remove_entry::remove_below(&root, &parent_relative, name, recursive.unwrap_or(false))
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
        let root_temp = tempfile::tempdir().expect("a temporary folder");
        let root = root_temp.path().join(format!(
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
    }

    /// The path is checked, then removed. A parent folder renamed away and replaced by a link to a
    /// folder outside the vault in between must not send the recursive removal outside.
    #[cfg(unix)]
    #[test]
    fn a_parent_swapped_for_a_link_after_the_check_cannot_redirect_a_recursive_removal() {
        use std::os::unix::fs::symlink;

        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join(format!(
            "ontology-atlas-remove-race-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let vault = base.join("vault");
        let outside = base.join("outside");
        fs::create_dir_all(vault.join("docs/drafts/deep")).unwrap();
        fs::write(vault.join("docs/drafts/deep/note.md"), "inside").unwrap();
        fs::create_dir_all(outside.join("drafts/deep")).unwrap();
        fs::write(outside.join("drafts/keep.md"), "outside").unwrap();
        fs::write(outside.join("drafts/deep/keep.md"), "outside").unwrap();

        let result = remove_vault_entry_after_validation(
            vault.to_string_lossy().into_owned(),
            "docs/drafts".into(),
            Some(true),
            || {
                fs::rename(vault.join("docs"), vault.join("docs-moved")).unwrap();
                symlink(&outside, vault.join("docs")).unwrap();
            },
        );

        assert_eq!(
            fs::read_to_string(outside.join("drafts/keep.md")).unwrap(),
            "outside",
            "the removal followed the swapped link out of the vault: {result:?}"
        );
        assert!(outside.join("drafts/deep/keep.md").exists());
        assert!(
            result.is_err(),
            "the swapped parent was entered: {result:?}"
        );
    }

    /// Below the opened target, a folder swapped for a link is unlinked, never entered.
    #[cfg(unix)]
    #[test]
    fn a_link_inside_a_removed_folder_is_unlinked_and_its_target_kept() {
        use std::os::unix::fs::symlink;

        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("ontology-atlas-remove-inner-link");
        let vault = base.join("vault");
        let outside = base.join("outside");
        fs::create_dir_all(vault.join("docs/inner")).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("keep.md"), "outside").unwrap();
        symlink(&outside, vault.join("docs/inner/escape")).unwrap();
        symlink(outside.join("keep.md"), vault.join("docs/file-link.md")).unwrap();

        remove_vault_entry_blocking(
            vault.to_string_lossy().into_owned(),
            "docs".into(),
            Some(true),
        )
        .unwrap();

        assert!(!vault.join("docs").exists());
        assert_eq!(
            fs::read_to_string(outside.join("keep.md")).unwrap(),
            "outside"
        );
    }

    #[cfg(unix)]
    #[test]
    fn remove_vault_entry_unlinks_an_internal_symlink_without_deleting_its_target() {
        use std::os::unix::fs::symlink;

        let nonce = std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root_temp = tempfile::tempdir().expect("a temporary folder");
        let root = root_temp
            .path()
            .join(format!("ontology-atlas-remove-link-{nonce}"));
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
    }
}

#[cfg(test)]
mod atomic_write_tests {
    #[cfg(unix)]
    use super::ensure_vault_directory_after_validation;
    use super::{write_text_atomically, write_vault_text_file_after_validation};

    #[cfg(unix)]
    #[test]
    fn vault_write_is_not_redirected_when_parent_is_replaced_after_validation() {
        use std::os::unix::fs::symlink;

        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join(format!(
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
            None,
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
    }

    #[cfg(unix)]
    #[test]
    fn vault_mkdir_has_no_outside_effect_when_parent_is_replaced_after_validation() {
        use std::os::unix::fs::symlink;

        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join(format!(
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
    }

    #[cfg(unix)]
    #[test]
    fn vault_write_replaces_a_hardlink_without_modifying_its_other_path() {
        use std::os::unix::fs::MetadataExt;

        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join(format!(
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
            None,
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
    }

    /// Two writes to one file can run at once. Each must still land whole: the file holds exactly one of
    /// them, with no temporary file left behind.
    #[test]
    fn concurrent_command_writes_to_one_file_leave_one_complete_version() {
        let dir_temp = tempfile::tempdir().expect("a temporary folder");
        let dir = dir_temp.path().join(format!(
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
                super::write_vault_text_file(
                    root.clone(),
                    "note.md".into(),
                    first.clone(),
                    None,
                    None,
                    None,
                ),
                super::write_vault_text_file(
                    root.clone(),
                    "note.md".into(),
                    second.clone(),
                    None,
                    None,
                    None,
                ),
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
    }

    fn set_mtime(path: &std::path::Path, seconds: u64) {
        std::fs::File::options()
            .write(true)
            .open(path)
            .unwrap()
            .set_modified(std::time::UNIX_EPOCH + std::time::Duration::from_secs(seconds))
            .unwrap();
    }

    fn names_in(folder: &std::path::Path) -> Vec<String> {
        let mut names: Vec<String> = std::fs::read_dir(folder)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    /// The WebView checks the time it read before it writes, but another writer can land between
    /// that check and the rename. The time is checked again right before the rename, so the newer
    /// text is kept and the save answers with the conflict the WebView reports.
    #[test]
    fn a_save_made_from_an_older_read_is_refused_at_the_rename() {
        let vault = scratch("stale-save");
        std::fs::create_dir_all(&vault).unwrap();
        let note = vault.join("note.md");
        std::fs::write(&note, "as read").unwrap();
        set_mtime(&note, 978_307_200);
        let read = crate::vault::read::read_vault_text_file(
            vault.to_string_lossy().into_owned(),
            "note.md".into(),
        )
        .unwrap();
        let expected = read.last_modified() as f64;
        assert_eq!(expected, 978_307_200_000.0);

        let refused = write_vault_text_file_after_validation(
            vault.to_string_lossy().into_owned(),
            "note.md".into(),
            "my save".into(),
            Some(expected),
            || {
                std::fs::write(&note, "their newer text").unwrap();
                set_mtime(&note, 978_307_260);
            },
        )
        .unwrap_err();

        assert!(refused.starts_with("Vault conflict:"), "{refused}");
        assert!(refused.contains("(changed on disk)"), "{refused}");
        assert!(
            refused.contains("expectedMtime=978307200000 currentMtime=978307260000."),
            "{refused}"
        );
        assert_eq!(std::fs::read_to_string(&note).unwrap(), "their newer text");
        assert_eq!(names_in(&vault), ["note.md"], "a temporary was left");

        write_vault_text_file_after_validation(
            vault.to_string_lossy().into_owned(),
            "note.md".into(),
            "my save".into(),
            Some(978_307_260_000.0),
            || {},
        )
        .unwrap();
        assert_eq!(std::fs::read_to_string(&note).unwrap(), "my save");

        std::fs::remove_file(&note).unwrap();
        let gone = write_vault_text_file_after_validation(
            vault.to_string_lossy().into_owned(),
            "note.md".into(),
            "my save".into(),
            Some(978_307_260_000.0),
            || {},
        )
        .unwrap_err();
        assert!(gone.contains("currentMtime=null."), "{gone}");
        assert!(!note.exists(), "a deleted file was written back");
        std::fs::remove_dir_all(&vault).ok();
    }

    /// A save made from a text it kept is checked by those exact bytes right before the rename.
    /// The first change keeps the file's time and its length, as an edit inside the clock's grain
    /// can, so only the bytes tell it apart; a longer text and a deleted file are refused too.
    #[test]
    fn a_save_from_a_kept_text_is_refused_when_the_file_holds_another_at_the_rename() {
        use super::{WriteChecks, write_vault_bytes_after_validation};
        use crate::test_folder::rewrite_keeping_its_time;
        let vault = scratch("kept-text");
        std::fs::create_dir_all(&vault).unwrap();
        let note = vault.join("note.md");
        std::fs::write(&note, "as read").unwrap();
        let save = |after_validation: &dyn Fn()| {
            write_vault_bytes_after_validation(
                vault.to_string_lossy().into_owned(),
                "note.md".into(),
                b"my save",
                WriteChecks {
                    expected_bytes: Some(b"as read"),
                    ..WriteChecks::default()
                },
                after_validation,
            )
        };

        let refused = save(&|| rewrite_keeping_its_time(&note, b"as reaD")).unwrap_err();
        assert!(refused.starts_with("Vault conflict:"), "{refused}");
        assert_eq!(std::fs::read_to_string(&note).unwrap(), "as reaD");
        assert_eq!(names_in(&vault), ["note.md"], "a temporary was left");

        let refused = save(&|| rewrite_keeping_its_time(&note, b"as read, then more")).unwrap_err();
        assert!(refused.starts_with("Vault conflict:"), "{refused}");
        assert_eq!(
            std::fs::read_to_string(&note).unwrap(),
            "as read, then more"
        );

        let refused = save(&|| std::fs::remove_file(&note).unwrap()).unwrap_err();
        assert!(refused.starts_with("Vault conflict:"), "{refused}");
        assert!(!note.exists(), "a deleted file was written back");

        std::fs::write(&note, "as read").unwrap();
        save(&|| {}).unwrap();
        assert_eq!(std::fs::read_to_string(&note).unwrap(), "my save");
    }

    /// A new file is made only where the name is still free: a file that appeared there since the
    /// caller looked is a conflict and kept, never emptied.
    #[test]
    fn a_new_file_is_refused_where_a_file_appeared_since_the_name_was_free() {
        use super::{WriteChecks, write_vault_bytes_after_validation};
        let vault = scratch("create-new");
        std::fs::create_dir_all(&vault).unwrap();
        let note = vault.join("note.md");
        let create = |after_validation: &dyn Fn()| {
            write_vault_bytes_after_validation(
                vault.to_string_lossy().into_owned(),
                "note.md".into(),
                b"",
                WriteChecks {
                    create_new: true,
                    ..WriteChecks::default()
                },
                after_validation,
            )
        };

        let refused = create(&|| std::fs::write(&note, "their new note").unwrap()).unwrap_err();
        assert!(refused.starts_with("Vault conflict:"), "{refused}");
        assert_eq!(std::fs::read_to_string(&note).unwrap(), "their new note");
        assert_eq!(names_in(&vault), ["note.md"], "a temporary was left");

        std::fs::remove_file(&note).unwrap();
        create(&|| {}).unwrap();
        assert_eq!(std::fs::read_to_string(&note).unwrap(), "");
    }

    /// The byte check reads an open file and the rename replaces whatever the name then holds. A
    /// file renamed over the name while the check reads, as a sync client or an editor saves,
    /// holds an edit the check never read, so the save is refused and that file kept. On Unix the
    /// edit keeps the old file's length and time, so only the file's identity tells it apart.
    #[cfg(any(unix, windows))]
    #[test]
    fn a_file_renamed_over_the_name_while_the_check_reads_is_a_conflict() {
        use super::{AFTER_THE_BYTE_CHECK_OPENS, WriteChecks, write_vault_bytes_after_validation};
        let vault = scratch("kept-text-renamed-over");
        std::fs::create_dir_all(&vault).unwrap();
        let note = vault.join("note.md");
        let mut edits: Vec<(&str, bool)> = vec![("their longer edit", false)];
        if cfg!(unix) {
            edits.push(("as reaD", true));
        }
        for (edit, keeps_length_and_time) in edits {
            std::fs::write(&note, "as read").unwrap();
            let (renamed_over, incoming) = (note.clone(), vault.join("incoming.tmp"));
            AFTER_THE_BYTE_CHECK_OPENS.set(Some(Box::new(move || {
                std::fs::write(&incoming, edit).unwrap();
                if keeps_length_and_time {
                    let modified = std::fs::metadata(&renamed_over)
                        .unwrap()
                        .modified()
                        .unwrap();
                    std::fs::File::options()
                        .write(true)
                        .open(&incoming)
                        .and_then(|file| file.set_modified(modified))
                        .unwrap();
                }
                std::fs::rename(&incoming, &renamed_over).unwrap();
            })));

            let refused = write_vault_bytes_after_validation(
                vault.to_string_lossy().into_owned(),
                "note.md".into(),
                b"my save",
                WriteChecks {
                    expected_bytes: Some(b"as read"),
                    ..WriteChecks::default()
                },
                || {},
            )
            .unwrap_err();

            assert!(
                AFTER_THE_BYTE_CHECK_OPENS.take().is_none(),
                "the rename never ran"
            );
            assert!(refused.starts_with("Vault conflict:"), "{edit}: {refused}");
            assert_eq!(std::fs::read_to_string(&note).unwrap(), edit);
            assert_eq!(names_in(&vault), ["note.md"], "a temporary was left");
        }
    }

    /// The byte check opens what is at the name without following a link, so a link swapped in
    /// after the path checks is a conflict even when its target holds exactly the text read: the
    /// target is never read as the note, and neither it nor the link is replaced.
    #[cfg(unix)]
    #[test]
    fn a_link_to_a_file_holding_the_text_read_is_a_conflict_at_the_rename() {
        use super::{WriteChecks, write_vault_bytes_after_validation};
        let base = scratch("kept-text-link");
        let vault = base.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        let note = vault.join("note.md");
        let outside = base.join("outside.md");
        std::fs::write(&note, "as read").unwrap();
        std::fs::write(&outside, "as read").unwrap();

        let refused = write_vault_bytes_after_validation(
            vault.to_string_lossy().into_owned(),
            "note.md".into(),
            b"my save",
            WriteChecks {
                expected_bytes: Some(b"as read"),
                ..WriteChecks::default()
            },
            || {
                std::fs::remove_file(&note).unwrap();
                std::os::unix::fs::symlink(&outside, &note).unwrap();
            },
        )
        .unwrap_err();

        assert!(refused.starts_with("Vault conflict:"), "{refused}");
        assert_eq!(std::fs::read_to_string(&outside).unwrap(), "as read");
        assert!(
            std::fs::symlink_metadata(&note)
                .unwrap()
                .file_type()
                .is_symlink(),
            "the link was replaced"
        );
        assert_eq!(names_in(&vault), ["note.md"], "a temporary was left");
    }

    /// On Windows the byte check opens the entry as itself, so a file link swapped in after the
    /// path checks is a conflict even when its target outside the vault holds exactly the text
    /// read, and neither the target nor the link is replaced. Making a link needs Developer Mode
    /// or elevation; without either there is nothing to check.
    #[cfg(windows)]
    #[test]
    fn a_windows_file_link_to_a_file_holding_the_text_read_is_a_conflict_at_the_rename() {
        use super::{WriteChecks, write_vault_bytes_after_validation};
        let base = scratch("kept-text-windows-link");
        let vault = base.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        let note = vault.join("note.md");
        let outside = base.join("outside.md");
        std::fs::write(&note, "as read").unwrap();
        std::fs::write(&outside, "as read").unwrap();
        let planted = std::cell::Cell::new(false);

        let refused = write_vault_bytes_after_validation(
            vault.to_string_lossy().into_owned(),
            "note.md".into(),
            b"my save",
            WriteChecks {
                expected_bytes: Some(b"as read"),
                ..WriteChecks::default()
            },
            || {
                std::fs::remove_file(&note).unwrap();
                planted.set(std::os::windows::fs::symlink_file(&outside, &note).is_ok());
            },
        )
        .unwrap_err();
        if !planted.get() {
            return;
        }

        assert!(refused.starts_with("Vault conflict:"), "{refused}");
        assert_eq!(std::fs::read_to_string(&outside).unwrap(), "as read");
        assert!(
            std::fs::symlink_metadata(&note)
                .unwrap()
                .file_type()
                .is_symlink(),
            "the link was replaced"
        );
        assert_eq!(names_in(&vault), ["note.md"], "a temporary was left");
    }

    /// A FIFO swapped in at the name is opened without waiting for a writer and holds nothing, so
    /// the save answers with a conflict instead of hanging on the open.
    #[cfg(unix)]
    #[test]
    fn a_fifo_at_the_name_is_a_conflict_and_the_save_returns() {
        use super::{WriteChecks, write_vault_bytes_after_validation};
        let vault = scratch("kept-text-fifo");
        std::fs::create_dir_all(&vault).unwrap();
        let note = vault.join("note.md");
        std::fs::write(&note, "as read").unwrap();

        let refused = write_vault_bytes_after_validation(
            vault.to_string_lossy().into_owned(),
            "note.md".into(),
            b"my save",
            WriteChecks {
                expected_bytes: Some(b"as read"),
                ..WriteChecks::default()
            },
            || {
                std::fs::remove_file(&note).unwrap();
                crate::directory_handles::make_fifo(&note);
            },
        )
        .unwrap_err();

        assert!(refused.starts_with("Vault conflict:"), "{refused}");
        use std::os::unix::fs::FileTypeExt;
        assert!(
            std::fs::symlink_metadata(&note)
                .unwrap()
                .file_type()
                .is_fifo(),
            "the FIFO was replaced"
        );
        assert_eq!(names_in(&vault), ["note.md"], "a temporary was left");
    }

    /// A person's save is checked against the text it was made from: the read's, then the text
    /// the save before it wrote, since people save one note many times without reading it between
    /// saves. An agent's edit that lands between two saves is kept instead of erased, even one
    /// that keeps the file's time, as an edit inside the clock's grain does.
    #[test]
    fn a_save_after_a_save_is_checked_against_the_first_save() {
        let vault = scratch("save-after-save");
        std::fs::create_dir_all(&vault).unwrap();
        let note = vault.join("note.md");
        std::fs::write(&note, "as read").unwrap();
        let root = vault.to_string_lossy().into_owned();
        let save = |content: &str, expected: &str| {
            tauri::async_runtime::block_on(super::write_vault_text_file(
                root.clone(),
                "note.md".into(),
                content.into(),
                Some(expected.into()),
                None,
                None,
            ))
        };
        let read =
            crate::vault::read::read_vault_text_file(root.clone(), "note.md".into()).unwrap();

        save("first save", read.text()).unwrap();
        save("second save", "first save").unwrap();
        assert_eq!(std::fs::read_to_string(&note).unwrap(), "second save");

        crate::test_folder::rewrite_keeping_its_time(&note, b"the agent's edit");
        let refused = save("third save", "second save").unwrap_err();

        assert!(refused.contains("(changed on disk)"), "{refused}");
        assert_eq!(std::fs::read_to_string(&note).unwrap(), "the agent's edit");
        std::fs::remove_dir_all(&vault).ok();
    }

    /// A read-only file is refused as the MCP writer refuses it, not replaced by a rename.
    #[test]
    fn a_read_only_file_is_refused_and_left_as_it_was() {
        let vault = scratch("read-only");
        std::fs::create_dir_all(&vault).unwrap();
        let note = vault.join("locked.md");
        std::fs::write(&note, "locked text").unwrap();
        let mut permissions = std::fs::metadata(&note).unwrap().permissions();
        permissions.set_readonly(true);
        std::fs::set_permissions(&note, permissions).unwrap();
        // A superuser may write any file, so the check has nothing to refuse.
        if std::fs::OpenOptions::new().append(true).open(&note).is_ok() {
            return;
        }

        let refused = write_vault_text_file_after_validation(
            vault.to_string_lossy().into_owned(),
            "locked.md".into(),
            "replaced".into(),
            None,
            || {},
        )
        .unwrap_err();

        assert!(refused.contains("is read-only"), "{refused}");
        assert!(
            refused.to_lowercase().contains("permission denied"),
            "the WebView reads this as a permission failure: {refused}"
        );
        assert_eq!(std::fs::read_to_string(&note).unwrap(), "locked text");
        assert_eq!(names_in(&vault), ["locked.md"]);
        let mut permissions = std::fs::metadata(&note).unwrap().permissions();
        #[expect(
            clippy::permissions_set_readonly_false,
            reason = "the test cleans up its own file"
        )]
        permissions.set_readonly(false);
        std::fs::set_permissions(&note, permissions).unwrap();
        std::fs::remove_dir_all(&vault).ok();
    }

    /// The temporary name adds the file's own name to a marker; a long name must still fit the
    /// 255-byte limit of one folder entry.
    #[test]
    fn a_file_name_near_the_limit_is_saved() {
        let vault = scratch("long-name");
        std::fs::create_dir_all(&vault).unwrap();
        let name = format!("{}.md", "a".repeat(240));
        write_vault_text_file_after_validation(
            vault.to_string_lossy().into_owned(),
            name.clone(),
            "long".into(),
            None,
            || {},
        )
        .unwrap();
        assert_eq!(std::fs::read_to_string(vault.join(&name)).unwrap(), "long");
        assert_eq!(names_in(&vault), [name]);
        std::fs::remove_dir_all(&vault).ok();
    }

    fn scratch(label: &str) -> crate::test_folder::TestFolder {
        crate::test_folder::TestFolder::new(label)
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
                None,
                None,
                None,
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
            None,
            None,
            None,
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
        let dir_temp = tempfile::tempdir().expect("a temporary folder");
        let dir = dir_temp.path().join("oatlas-atomic");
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
    }

    #[test]
    fn a_failed_write_leaves_the_original_untouched() {
        let dir_temp = tempfile::tempdir().expect("a temporary folder");
        let dir = dir_temp.path().join("oatlas-atomic-fail");
        std::fs::create_dir_all(&dir).unwrap();
        // A directory target makes rename fail.
        let target = dir.join("as-dir");
        std::fs::create_dir_all(&target).unwrap();

        let result = write_text_atomically(&target, "new");

        assert!(result.is_err(), "overwrote a directory with a file");
        assert!(target.is_dir(), "the target became a file");
    }

    #[cfg(unix)]
    #[test]
    fn a_preexisting_temporary_symlink_cannot_redirect_an_atomic_write() {
        use std::os::unix::fs::symlink;

        let dir_temp = tempfile::tempdir().expect("a temporary folder");
        let dir = dir_temp.path().join(format!(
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
    }
}
