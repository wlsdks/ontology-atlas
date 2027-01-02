use super::save_over::{Over, SIDECAR_FOLDER, SaveOver};
#[cfg(not(unix))]
use super::scope::resolve_write_target_inside;
use super::scope::{
    canonical_root, normalize_relative_path, resolve_directory_target_inside, resolve_inside,
};
use crate::blocking::run_blocking;
#[cfg(unix)]
use confined_files::folder_entries;
use std::fs;
use std::path::Path;

/// Whole milliseconds since 1970 as the reading a conflict names and a page gets.
pub(super) fn reading(milliseconds: i64) -> ::confined_files::ModifiedTime {
    ::confined_files::ModifiedTime::from_nanoseconds(i128::from(milliseconds) * 1_000_000)
}

/// The answer a save gets when the file is no longer the version it was made from: the crate's
/// `VaultConflict`, whose words the WebView turns into its conflict error.
pub fn changed_on_disk(
    relative_path: &str,
    expected: Option<f64>,
    current: Option<i64>,
) -> ::confined_files::VaultConflict {
    ::confined_files::VaultConflict {
        slug: relative_path.to_string(),
        expected_modified: expected.map(::confined_files::ModifiedTime::from_milliseconds),
        current_modified: current.map(reading),
    }
}

/// Why a save or a removal checked against what it was made from did not happen: the name no
/// longer holds that, or any other failure, in words. A caller that answers a conflict in its own
/// words matches the variant, so no rewording of the sentence can hide one; the page's commands
/// keep the words.
#[derive(Debug)]
pub enum CheckedWriteError {
    Conflict(::confined_files::VaultConflict),
    Other(String),
}

impl From<CheckedWriteError> for String {
    fn from(error: CheckedWriteError) -> Self {
        match error {
            CheckedWriteError::Conflict(conflict) => conflict.to_string(),
            CheckedWriteError::Other(words) => words,
        }
    }
}

/// What the check right before the rename found against it, kept beside the writer's own words, which
/// would say only that the file could not be replaced.
type Noted = std::cell::Cell<Option<CheckedWriteError>>;

/// The checked answer: what the check `noted` when it stopped the write, else `done`'s words.
fn checked(noted: &Noted, done: Result<(), String>) -> Result<(), CheckedWriteError> {
    match noted.take() {
        Some(refused) => Err(refused),
        None => done.map_err(CheckedWriteError::Other),
    }
}

/// Whether the file now there is the version read: its modification time in whole milliseconds,
/// as the read returned it. A file gone since is a change too.
pub(super) fn is_the_version_read(expected: f64, current: Option<i64>) -> bool {
    let read = ::confined_files::ModifiedTime::from_milliseconds(expected.floor());
    current == Some(read.whole_milliseconds())
}

/// A file a person or a tool marked read-only is refused, not replaced: the rename would put a
/// new file under the name without asking the old one. The words carry the system's
/// `Permission denied`, which the WebView reads as a permission failure.
fn read_only_refusal(relative_path: &str, error: &std::io::Error) -> String {
    format!("{relative_path} is read-only, so it was not replaced: {error}")
}

#[cfg(unix)]
mod unix_checks {
    use confined_files::directory_handles::EntryFacts;
    use rustix::fs::{Access, AtFlags};
    use std::ffi::CStr;
    use std::io;

    use super::Over;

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
        match confined_files::directory_handles::entry_facts_at(parent, name) {
            Ok(facts) => Ok(Some(facts)),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error),
        }
    }

    /// The modification time in whole milliseconds.
    pub(super) fn whole_milliseconds(facts: &EntryFacts) -> i64 {
        facts
            .modified_seconds
            .saturating_mul(1000)
            .saturating_add(facts.modified_nanoseconds.div_euclid(1_000_000))
    }

    /// The facts of the file at the name, taken from the open file after it was read, when it is
    /// a plain file holding exactly the bytes `over` states; `None` when nothing is there, a link, a
    /// folder or other bytes. Opened without following a link.
    pub(super) fn facts_of_file_holding(
        parent: &std::fs::File,
        name: &CStr,
        over: Over<'_>,
    ) -> io::Result<Option<EntryFacts>> {
        use confined_files::directory_handles::{Refusal, open_file_at, open_file_facts};
        match open_file_at(parent, name) {
            Ok(file) if super::file_holds_bytes(&file, over)? => open_file_facts(&file).map(Some),
            Ok(_) | Err((Refusal::Missing | Refusal::Link | Refusal::NotAFolder, _)) => Ok(None),
            Err((_, error)) => Err(error),
        }
    }

    /// The file at `name`; nothing there or a link holds nothing to read.
    pub(super) fn open_entry(
        parent: &std::fs::File,
        name: &CStr,
    ) -> io::Result<Option<std::fs::File>> {
        use confined_files::directory_handles::{Refusal, open_file_at};
        match open_file_at(parent, name) {
            Ok(file) => Ok(Some(file)),
            Err((Refusal::Missing | Refusal::Link, _)) => Ok(None),
            Err((_, error)) => Err(error),
        }
    }
}

/// Whether the open `file` is a plain file holding exactly the bytes `over` states. Stated bytes are
/// compared one by one, reading one past them at most, so a longer file is told apart without reading
/// it whole; a stated sha256 is compared with the file's own.
#[cfg(any(unix, windows))]
fn file_holds_bytes(file: &fs::File, over: Over<'_>) -> std::io::Result<bool> {
    use std::io::Read;
    #[cfg(test)]
    after_the_byte_check_opens();
    if !file.metadata()?.is_file() {
        return Ok(false);
    }
    match over {
        Over::Bytes(expected) => {
            let mut held = Vec::with_capacity(expected.len() + 1);
            file.take(expected.len() as u64 + 1)
                .read_to_end(&mut held)?;
            Ok(held == expected)
        }
        Over::Sha256(expected) => {
            Ok(::confined_files::sha256_hex_of_stream(&mut { file })? == expected)
        }
        Over::ReadAt(_) | Over::NewFile | Over::Unchecked(_) => Ok(false),
    }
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

    use super::Over;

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

    pub(super) fn modified_whole_milliseconds(path: &Path) -> io::Result<Option<i64>> {
        match std::fs::symlink_metadata(path) {
            Ok(metadata) => {
                let modified = crate::read::whole_milliseconds_since_epoch(metadata.modified()?);
                Ok(Some(modified))
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error),
        }
    }

    /// The entry at `path`, opened as itself (`FILE_FLAG_OPEN_REPARSE_POINT`), so a link swapped in
    /// is never followed and its handle's facts tell it; a folder opens too
    /// (`FILE_FLAG_BACKUP_SEMANTICS`) and is told the same way.
    pub(super) fn open_entry(path: &Path) -> io::Result<Option<std::fs::File>> {
        use std::os::windows::fs::OpenOptionsExt;
        use windows_sys::Win32::Storage::FileSystem::{
            FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
        };
        let opened = std::fs::OpenOptions::new()
            .read(true)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS)
            .open(path);
        match opened {
            Ok(file) => Ok(Some(file)),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error),
        }
    }

    /// Whether `path` is a plain file holding what `over` states; nothing there, a link or a
    /// folder holds nothing. The bytes read count only while the name still shows the open file's
    /// write time and size: another file renamed over it during the read would otherwise be
    /// replaced unread.
    pub(super) fn holds_bytes(path: &Path, over: Over<'_>) -> io::Result<bool> {
        let Some(file) = open_entry(path)? else {
            return Ok(false);
        };
        if !super::file_holds_bytes(&file, over)? {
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
/// `over` is what the save was made from, the WebView's read or last save of the file: when the name
/// holds anything else at the moment of the rename, nothing is written and the answer is the
/// conflict the WebView reports. A text is compared with the file's exact bytes, so an edit inside
/// the clock's grain, which keeps the file's time, is seen too.
#[tauri::command]
pub async fn write_vault_text_file(
    root_path: String,
    relative_path: String,
    content: String,
    over: SaveOver,
) -> Result<(), String> {
    write_vault_text_file_checked(root_path, relative_path, content, over)
        .await
        .map_err(String::from)
}

/// [`write_vault_text_file`] for a caller that answers a conflict in its own words: the same save,
/// with the conflict as its type.
pub async fn write_vault_text_file_checked(
    root_path: String,
    relative_path: String,
    content: String,
    over: SaveOver,
) -> Result<(), CheckedWriteError> {
    run_blocking(move || {
        Ok(write_text_for_person(
            &root_path,
            &relative_path,
            &content,
            None,
            &over,
        ))
    })
    .await
    .map_err(CheckedWriteError::Other)?
}

/// Makes the new file of a renamed note with the permission bits of the old one, which stays for the caller to remove.
pub async fn write_moved_vault_text_file(
    root_path: String,
    old_relative_path: String,
    new_relative_path: String,
    content: String,
) -> Result<(), CheckedWriteError> {
    run_blocking(move || {
        #[cfg(unix)]
        let old_permission_bits = permission_bits_of(&root_path, &old_relative_path)?;
        #[cfg(not(unix))]
        let old_permission_bits = {
            let _ = old_relative_path;
            None
        };
        Ok(write_text_for_person(
            &root_path,
            &new_relative_path,
            &content,
            old_permission_bits,
            &SaveOver::NewFile,
        ))
    })
    .await
    .map_err(CheckedWriteError::Other)?
}

/// The permission bits of the file there, `None` when there is none.
#[cfg(unix)]
fn permission_bits_of(root_path: &str, relative_path: &str) -> Result<Option<u32>, String> {
    use std::os::unix::fs::PermissionsExt;
    let file = canonical_root(root_path)?.join(normalize_relative_path(relative_path)?);
    match fs::symlink_metadata(file) {
        Ok(facts) => Ok(facts.is_file().then(|| facts.permissions().mode() & 0o777)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

fn write_text_for_person(
    root_path: &str,
    relative_path: &str,
    content: &str,
    mode: Option<u32>,
    over: &SaveOver,
) -> Result<(), CheckedWriteError> {
    crate::undo_store::person_write(root_path, relative_path, || {
        let noted = std::cell::Cell::new(None);
        let done = write_noting_conflict(
            root_path,
            relative_path,
            content.as_bytes(),
            mode,
            over.as_over(),
            || {},
            &noted,
        );
        checked(&noted, done)
    })
}

#[cfg(test)]
pub(super) fn write_vault_text_file_blocking(
    root_path: String,
    relative_path: String,
    content: &str,
    over: Over<'_>,
) -> Result<(), String> {
    write_vault_bytes_blocking(root_path, relative_path, content.as_bytes(), None, over)
}

#[expect(
    clippy::needless_pass_by_value,
    reason = "passed to `map` or `map_err` as a function, which hands over its argument"
)]
/// Writes exactly `bytes`, for an undo putting back a version that need not be UTF-8. With `mode`
/// the file gets those permission bits (Unix); without, a replaced file keeps its own. The write is
/// refused unless the name holds what `over` states at the moment of the rename.
pub fn write_vault_bytes_blocking(
    root_path: String,
    relative_path: String,
    bytes: &[u8],
    mode: Option<u32>,
    over: Over<'_>,
) -> Result<(), String> {
    write_vault_bytes_after_validation(&root_path, &relative_path, bytes, mode, over, || {})
}

/// Held from a write's check of the file to its rename, or a removal's: two saves of the app made from
/// one text at once would otherwise both find it, and the second would replace the first unseen.
fn one_at_a_time() -> std::sync::MutexGuard<'static, ()> {
    static REPLACING: std::sync::Mutex<()> = std::sync::Mutex::new(());
    REPLACING
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// One name of the vault, as the platform's checks look at it: through the open folder that holds it,
/// or on Windows by its path.
#[derive(Clone, Copy)]
pub(super) struct Entry<'a> {
    #[cfg(unix)]
    pub(super) parent: &'a fs::File,
    #[cfg(unix)]
    pub(super) name: &'a std::ffi::CStr,
    #[cfg(not(unix))]
    pub(super) path: &'a std::path::Path,
}

/// The conflict when what `entry` holds is not what `over` states, `None` when it is.
fn conflict_at(
    entry: Entry<'_>,
    relative_path: &str,
    over: Over<'_>,
) -> std::io::Result<Option<::confined_files::VaultConflict>> {
    #[cfg(unix)]
    let (holds_bytes, current) = {
        let held = match over {
            Over::Bytes(_) | Over::Sha256(_) => {
                unix_checks::facts_of_file_holding(entry.parent, entry.name, over)?
            }
            _ => None,
        };
        // Stat after the read: the bytes read are the name's only while the name still holds the
        // file read, unchanged since, not one renamed over it in between.
        let named = unix_checks::entry_at(entry.parent, entry.name)?;
        (
            held.is_some() && held == named,
            named.as_ref().map(unix_checks::whole_milliseconds),
        )
    };
    #[cfg(windows)]
    let (holds_bytes, current) = (
        match over {
            Over::Bytes(_) | Over::Sha256(_) => windows_checks::holds_bytes(entry.path, over)?,
            _ => false,
        },
        windows_checks::modified_whole_milliseconds(entry.path)?,
    );
    #[cfg(not(any(unix, windows)))]
    let (holds_bytes, current) = {
        let _ = entry;
        (false, None)
    };
    let as_stated = match over {
        Over::Bytes(_) | Over::Sha256(_) => holds_bytes,
        Over::ReadAt(expected) => is_the_version_read(expected, current),
        Over::NewFile => current.is_none(),
        Over::Unchecked(_) => true,
    };
    Ok((!as_stated).then(|| changed_on_disk(relative_path, over.expected_time(), current)))
}

/// Why the write or the removal that states `over` must not touch what `entry` holds, `None` when it
/// may.
fn refusal_at(
    entry: Entry<'_>,
    relative_path: &str,
    over: Over<'_>,
) -> std::io::Result<Option<CheckedWriteError>> {
    if let Some(record) = super::newer_sidecars::app_record(relative_path) {
        #[cfg(unix)]
        let held = unix_checks::open_entry(entry.parent, entry.name)?;
        #[cfg(windows)]
        let held = windows_checks::open_entry(entry.path)?;
        #[cfg(not(any(unix, windows)))]
        let held: Option<fs::File> = None;
        if let Some(file) = held
            && file.metadata()?.is_file()
            && record.is_newer(file)?
        {
            let words = atlas_contract::coded_error::coded("written-by-newer-atlas", relative_path);
            return Ok(Some(CheckedWriteError::Other(words)));
        }
    }
    Ok(conflict_at(entry, relative_path, over)?.map(CheckedWriteError::Conflict))
}

fn write_vault_bytes_after_validation(
    root_path: &str,
    relative_path: &str,
    content: &[u8],
    mode: Option<u32>,
    over: Over<'_>,
    after_validation: impl FnOnce(),
) -> Result<(), String> {
    let noted = std::cell::Cell::new(None);
    let done = write_noting_conflict(
        root_path,
        relative_path,
        content,
        mode,
        over,
        after_validation,
        &noted,
    );
    checked(&noted, done).map_err(String::from)
}

/// Notes what was `found` against the write and stops it; `None` lets it go on.
fn refuse_in(noted: &Noted, found: Option<CheckedWriteError>) -> std::io::Result<()> {
    let Some(found) = found else { return Ok(()) };
    noted.set(Some(found));
    Err(std::io::Error::other(
        "the check before the rename refused it",
    ))
}

/// Gives the filled `temporary` the name `entry`: over the file there, or for a new file only while
/// the name is free, else `taken` answers.
#[cfg(unix)]
fn take_name(
    entry: Entry<'_>,
    temporary: &std::ffi::CStr,
    over: Over<'_>,
    root_path: &str,
    taken: impl FnOnce() -> std::io::Result<()>,
) -> std::io::Result<()> {
    let Entry { parent, name } = entry;
    if !matches!(over, Over::NewFile) {
        return Ok(rustix::fs::renameat(parent, temporary, parent, name)?);
    }
    #[cfg(any(test, feature = "test-hooks"))]
    super::another_writer::may_change(root_path);
    #[cfg(not(any(test, feature = "test-hooks")))]
    let _ = root_path;
    match confined_files::directory_handles::move_new_at(parent, temporary, name) {
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => taken(),
        moved => moved,
    }
}

/// Writes `content` unless the name no longer holds what `over` states, or holds a record a newer
/// Atlas wrote. `noted` is set by the check right before the rename.
fn write_noting_conflict(
    root_path: &str,
    relative_path: &str,
    content: &[u8],
    mode: Option<u32>,
    over: Over<'_>,
    after_validation: impl FnOnce(),
    noted: &Noted,
) -> Result<(), String> {
    over.check_reason(relative_path)?;
    super::newer_sidecars::refuse_loss(relative_path, over, content)?;
    let mut replacing = None;
    let refuse = |found| refuse_in(noted, found);

    // Another writer took the free name between the check and the rename, which left its file alone.
    let name_taken = |entry: Entry<'_>| {
        let found = conflict_at(entry, relative_path, over)?;
        refuse(Some(CheckedWriteError::Conflict(found.unwrap_or_else(
            || changed_on_disk(relative_path, over.expected_time(), None),
        ))))
    };

    #[cfg(unix)]
    let written = {
        use std::os::unix::fs::PermissionsExt;

        let root = canonical_root(root_path)?;
        let relative = normalize_relative_path(relative_path)?;
        let parent_relative = relative.parent().unwrap_or_else(|| Path::new(""));
        let parent_relative = parent_relative.to_string_lossy();
        resolve_directory_target_inside(root_path, &parent_relative)?;
        let target = root.join(&relative);
        let existing_mode = match fs::symlink_metadata(&target) {
            Ok(metadata) if metadata.file_type().is_symlink() => {
                return Err("resolved path must stay inside the selected vault".into());
            }
            Ok(metadata) => Some(metadata.permissions().mode() & 0o7777),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
            Err(error) => return Err(error.to_string()),
        };
        let root_handle = folder_entries::open_absolute_directory_no_follow(&root)?;
        let (parent, file_name) = folder_entries::open_entry_parent(&root_handle, relative_path)?;
        after_validation();
        unix_checks::check_writable(&parent, &file_name)
            .map_err(|error| read_only_refusal(relative_path, &error))?;
        // A replaced file keeps its mode, so Git sees no mode change beside the new text.
        let mode = mode.or(existing_mode);
        let entry = Entry {
            parent: &parent,
            name: &file_name,
        };
        folder_entries::publish_entry_with_guard(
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
                #[cfg(any(test, feature = "test-hooks"))]
                super::another_writer::may_change(root_path);
                replacing = Some(one_at_a_time());
                refuse(refusal_at(entry, relative_path, over)?)
            },
            |temporary| take_name(entry, temporary, over, root_path, || name_taken(entry)),
        )
    };

    // The path is resolved to the real place a link leads, but the write is confined by the
    // folder's handle: what the path named when it was resolved no longer decides where it lands.
    #[cfg(windows)]
    let written = {
        let _ = mode;
        let path = resolve_write_target_inside(root_path, relative_path)?;
        after_validation();
        let (folder, file_name) = super::scope::held_parent(&path)?;
        windows_checks::check_writable(&path)
            .map_err(|error| read_only_refusal(relative_path, &error))?;
        let entry = Entry { path: &path };
        let fill = |file: &mut fs::File| {
            use std::io::Write;
            file.write_all(content)
        };
        let check = || {
            #[cfg(any(test, feature = "test-hooks"))]
            super::another_writer::may_change(root_path);
            replacing = Some(one_at_a_time());
            refuse(refusal_at(entry, relative_path, over)?)?;
            #[cfg(any(test, feature = "test-hooks"))]
            if matches!(over, Over::NewFile) {
                super::another_writer::may_change(root_path);
            }
            Ok(())
        };
        if matches!(over, Over::NewFile) {
            use ::confined_files::Created;
            match folder.create_file_checked(file_name, fill, check) {
                Ok(Created::Taken) => name_taken(entry),
                created => created.map(|_| ()),
            }
        } else {
            folder.write_file_with(file_name, fill, check)
        }
        .map_err(|error| error.to_string())
    };

    drop(replacing);
    written
}

/// A person's removal of one file, refused as a save is when the name no longer holds what `over`
/// states: an edit nobody has read is never deleted. A link goes without that check, since the file
/// it names stays. A folder is refused.
#[tauri::command]
pub async fn remove_vault_entry(
    root_path: String,
    relative_path: String,
    over: SaveOver,
) -> Result<(), String> {
    remove_vault_entry_checked(root_path, relative_path, over)
        .await
        .map_err(String::from)
}

/// [`remove_vault_entry`] for a caller that answers a conflict in its own words: the same removal,
/// with the conflict as its type.
pub async fn remove_vault_entry_checked(
    root_path: String,
    relative_path: String,
    over: SaveOver,
) -> Result<(), CheckedWriteError> {
    run_blocking(move || Ok(remove_as_person(&root_path, &relative_path, over.as_over())))
        .await
        .map_err(CheckedWriteError::Other)?
}

/// A person's own removal, which no agent's undo later puts back.
pub fn remove_as_person(
    root_path: &str,
    relative_path: &str,
    over: Over<'_>,
) -> Result<(), CheckedWriteError> {
    crate::undo_store::person_write(root_path, relative_path, || {
        let noted = std::cell::Cell::new(None);
        let done = remove_noting_conflict(root_path, relative_path, over, || {}, &noted);
        checked(&noted, done)
    })
}

#[expect(
    clippy::needless_pass_by_value,
    reason = "passed to `map` or `map_err` as a function, which hands over its argument"
)]
pub fn remove_vault_entry_blocking(
    root_path: String,
    relative_path: String,
    over: Over<'_>,
) -> Result<(), String> {
    remove_vault_entry_after_validation(&root_path, &relative_path, over, || {})
}

fn remove_vault_entry_after_validation(
    root_path: &str,
    relative_path: &str,
    over: Over<'_>,
    after_validation: impl FnOnce(),
) -> Result<(), String> {
    let noted = std::cell::Cell::new(None);
    let done = remove_noting_conflict(root_path, relative_path, over, after_validation, &noted);
    checked(&noted, done).map_err(String::from)
}

/// Removes the file unless the name no longer holds what `over` states, or holds a record a newer
/// Atlas wrote; `noted` is set when that is why it was not removed.
fn remove_noting_conflict(
    root_path: &str,
    relative_path: &str,
    over: Over<'_>,
    after_validation: impl FnOnce(),
    noted: &Noted,
) -> Result<(), String> {
    over.check_reason(relative_path)?;
    let relative = normalize_relative_path(relative_path)?;
    if relative.as_os_str().is_empty() {
        return Err("refusing to remove the selected vault root".into());
    }
    let path = resolve_inside(root_path, relative_path)?;
    let root = canonical_root(root_path)?;
    let parent = path
        .parent()
        .ok_or_else(|| "remove target must have a parent directory".to_string())?;
    let name = path
        .file_name()
        .ok_or_else(|| "remove target must include a final name".to_string())?;
    let canonical_parent =
        confined_files::verbatim::canonicalize(parent).map_err(|err| err.to_string())?;
    // The parent's real path below the root: the removal opens each of its folders from the
    // root without following a link, so a link inside the vault still works and a folder swapped
    // for one after this check cannot send the removal elsewhere. Atlas's own folder is taken as
    // named instead, so a linked one is refused there, as a save refuses it.
    let resolved_parent = canonical_parent
        .strip_prefix(&root)
        .map_err(|_| String::from("resolved path must stay inside the selected vault"))?;
    let named_parent = relative.parent().unwrap_or_else(|| Path::new(""));
    let parent_relative = if relative.starts_with(SIDECAR_FOLDER) {
        named_parent
    } else {
        resolved_parent
    };

    let entry_metadata = fs::symlink_metadata(&path).map_err(|err| err.to_string())?;
    if entry_metadata.file_type().is_symlink() {
        let canonical_target =
            confined_files::verbatim::canonicalize(&path).map_err(|err| err.to_string())?;
        if !canonical_target.starts_with(&root) {
            return Err("resolved path must stay inside the selected vault".into());
        }
    }
    after_validation();
    #[cfg(any(test, feature = "test-hooks"))]
    super::another_writer::may_change(root_path);
    let _replacing = one_at_a_time();
    super::remove_entry::remove_below(&root, parent_relative, name, &|entry| {
        let refused = refusal_at(entry, relative_path, over)?;
        let words = refused
            .as_ref()
            .map(|_| "the check before the removal refused it".to_string());
        noted.set(refused);
        Ok(words)
    })
}

#[tauri::command]
pub async fn ensure_vault_directory(
    root_path: String,
    relative_path: String,
) -> Result<(), String> {
    run_blocking(move || {
        ensure_vault_directory_blocking(&root_path, &relative_path)?;
        let container = Path::new(&root_path);
        super::grants::opens_in_app_container(container, &container.join(&relative_path));
        Ok(())
    })
    .await
}

pub fn ensure_vault_directory_blocking(root_path: &str, relative_path: &str) -> Result<(), String> {
    ensure_vault_directory_after_validation(root_path, relative_path, || {})
}

fn ensure_vault_directory_after_validation(
    root_path: &str,
    relative_path: &str,
    after_validation: impl FnOnce(),
) -> Result<(), String> {
    #[cfg(unix)]
    {
        let root = canonical_root(root_path)?;
        let relative = normalize_relative_path(relative_path)?;
        resolve_directory_target_inside(root_path, relative_path)?;
        if relative.as_os_str().is_empty() {
            after_validation();
            return Ok(());
        }
        let directory_name = relative
            .file_name()
            .ok_or_else(|| "directory target must include a final name".to_string())?;
        let parent_path = relative.parent().unwrap_or_else(|| Path::new(""));
        let root_handle = folder_entries::open_absolute_directory_no_follow(&root)?;
        let parent =
            folder_entries::open_or_create_relative_directory(&root_handle, parent_path, 0o777)?;
        after_validation();
        let directory = folder_entries::open_or_create_relative_directory(
            &parent,
            Path::new(directory_name),
            0o777,
        )?;
        directory.sync_all().map_err(|error| error.to_string())?;
        parent.sync_all().map_err(|error| error.to_string())
    }

    #[cfg(windows)]
    {
        let path = resolve_directory_target_inside(root_path, relative_path)?;
        after_validation();
        super::scope::create_directory_inside(root_path, &path)
    }
}

#[tauri::command]
pub async fn vault_path_exists(
    root_path: String,
    relative_path: String,
    kind: String,
) -> Result<bool, String> {
    run_blocking(move || answer_path_exists(&root_path, &relative_path, &kind)).await
}

/// [`vault_path_exists_blocking`], its refusal saying when a newer Atlas wrote the grants.
pub(super) fn answer_path_exists(
    root_path: &str,
    relative_path: &str,
    kind: &str,
) -> Result<bool, String> {
    vault_path_exists_blocking(root_path, relative_path, kind)
        .map_err(super::grants::explain_refusal)
}

pub fn vault_path_exists_blocking(
    root_path: &str,
    relative_path: &str,
    kind: &str,
) -> Result<bool, String> {
    let path = resolve_inside(root_path, relative_path)?;
    let root = canonical_root(root_path)?;
    let path = match confined_files::verbatim::canonicalize(&path) {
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
    Ok(match kind {
        "file" => metadata.is_file(),
        "directory" => metadata.is_dir(),
        _ => false,
    })
}

#[cfg(test)]
mod tests {
    use super::super::save_over::Unchecked;
    use super::*;

    #[test]
    fn remove_vault_entry_rejects_root_removal() {
        let error =
            remove_vault_entry_blocking("/tmp/vault".into(), String::new(), Over::Bytes(b""))
                .unwrap_err();
        assert_eq!(error, "refusing to remove the selected vault root");
    }

    /// A folder is refused whatever is stated, since nothing states what a whole folder holds.
    #[test]
    fn remove_vault_entry_removes_a_file_it_was_told_of_and_never_a_folder() {
        let root = crate::test_folder::TestFolder::new("remove");
        fs::create_dir_all(root.join("docs/nested")).unwrap();
        fs::write(root.join("note.md"), "hello").unwrap();
        let path = root.to_string_lossy().to_string();

        remove_vault_entry_blocking(path.clone(), "note.md".into(), Over::Bytes(b"hello")).unwrap();
        assert!(!root.join("note.md").exists());

        for over in [Over::Bytes(b""), Over::NewFile, Over::ReadAt(0.0)] {
            remove_vault_entry_blocking(path.clone(), "docs".into(), over).unwrap_err();
        }
        assert!(root.join("docs/nested").exists());
    }

    /// The path is checked, then removed. A parent folder renamed away and replaced by a link to a
    /// folder outside the vault in between must not send the removal outside.
    #[cfg(unix)]
    #[test]
    fn a_parent_swapped_for_a_link_after_the_check_cannot_redirect_a_removal() {
        use std::os::unix::fs::symlink;

        let base = crate::test_folder::TestFolder::new("remove-race");
        let vault = base.join("vault");
        let outside = base.join("outside");
        fs::create_dir_all(vault.join("docs")).unwrap();
        fs::write(vault.join("docs/keep.md"), "same").unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("keep.md"), "same").unwrap();

        let result = remove_vault_entry_after_validation(
            &vault.to_string_lossy(),
            "docs/keep.md",
            Over::Bytes(b"same"),
            || {
                fs::rename(vault.join("docs"), vault.join("docs-moved")).unwrap();
                symlink(&outside, vault.join("docs")).unwrap();
            },
        );

        assert!(
            outside.join("keep.md").exists(),
            "the removal followed the swapped link out of the vault: {result:?}"
        );
        assert!(
            result.is_err(),
            "the swapped parent was entered: {result:?}"
        );
    }

    /// A folder can arrive with its `.ontology-atlas/` linked to another folder of the vault. A save
    /// there is refused, so a removal is too, whatever it states: the file it named is another one.
    #[cfg(unix)]
    #[test]
    fn a_removal_does_not_follow_a_linked_sidecar_to_another_folder_of_the_vault() {
        let root = crate::test_folder::TestFolder::new("remove-linked-sidecar");
        fs::create_dir_all(root.join("docs")).unwrap();
        fs::write(root.join("docs/agent-activity.json"), "kept").unwrap();
        std::os::unix::fs::symlink(root.join("docs"), root.join(".ontology-atlas")).unwrap();
        let path = root.to_string_lossy().to_string();
        let record = || String::from(".ontology-atlas/agent-activity.json");

        for over in [Over::Unchecked(Unchecked::AppRecord), Over::Bytes(b"kept")] {
            write_vault_text_file_blocking(path.clone(), record(), "new", over).unwrap_err();
            let removal = remove_vault_entry_blocking(path.clone(), record(), over);
            assert!(
                removal.is_err() && root.join("docs/agent-activity.json").exists(),
                "the removal stated {over:?} and followed the link: {removal:?}"
            );
        }
    }

    /// Only the two records are replaced or removed unread. Another file of the sidecar may hold a
    /// person's words: the connectors file is one they write.
    #[test]
    fn an_unchecked_write_reaches_the_two_records_and_no_other_file_of_the_sidecar() {
        let root = crate::test_folder::TestFolder::new("unchecked-records");
        fs::create_dir_all(root.join(".ontology-atlas/agent-activity.json-old")).unwrap();
        let path = root.to_string_lossy().to_string();
        let unchecked = Over::Unchecked(Unchecked::AppRecord);

        for record in ["agent-activity.json", "map-check-result.json"] {
            let relative = format!(".ontology-atlas/{record}");
            fs::write(root.join(&relative), "older").unwrap();
            write_vault_text_file_blocking(path.clone(), relative.clone(), "new", unchecked)
                .unwrap();
            assert_eq!(fs::read_to_string(root.join(&relative)).unwrap(), "new");
            remove_vault_entry_blocking(path.clone(), relative.clone(), unchecked).unwrap();
            assert!(!root.join(&relative).exists());
        }
        for other in [
            "connectors.json",
            "agent-activity.json-old/agent-activity.json",
            "../note.md",
        ] {
            let relative = format!(".ontology-atlas/{other}");
            fs::write(root.join(&relative), "kept").unwrap();
            write_vault_text_file_blocking(path.clone(), relative.clone(), "new", unchecked)
                .unwrap_err();
            remove_vault_entry_blocking(path.clone(), relative.clone(), unchecked).unwrap_err();
            assert_eq!(fs::read_to_string(root.join(&relative)).unwrap(), "kept");
        }
    }

    #[cfg(unix)]
    #[test]
    fn remove_vault_entry_unlinks_an_internal_symlink_without_deleting_its_target() {
        use std::os::unix::fs::symlink;

        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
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
            Over::NewFile,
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
    use super::{
        CheckedWriteError, Over, SaveOver, remove_vault_entry_checked,
        write_vault_bytes_after_validation, write_vault_text_file, write_vault_text_file_checked,
    };

    fn assert_a_copy_is_not_replaced(copy: &str, newer: &[u8]) {
        let vault = tempfile::tempdir().expect("a temporary folder");
        let kept = vault.path().join(copy);
        std::fs::create_dir_all(kept.parent().unwrap()).unwrap();
        std::fs::write(&kept, newer).unwrap();
        let written = write_vault_bytes_after_validation(
            &vault.path().to_string_lossy(),
            copy,
            b"this build's copy\n",
            None,
            Over::NewFile,
            || {},
        );
        assert!(written.is_err(), "a copy is only ever a new file");
        assert_eq!(std::fs::read(&kept).unwrap(), newer);
    }

    #[test]
    fn a_newer_round_copy_is_kept_as_it_is() {
        assert_a_copy_is_not_replaced(
            ".ontology-atlas/undone/round-1/wiki/pay.md",
            include_bytes!("../../../tests/fixtures/format-plus-one/undone/copy.md"),
        );
    }

    #[test]
    fn a_newer_removed_document_is_kept_as_it_is() {
        assert_a_copy_is_not_replaced(
            ".ontology-atlas/removed/20270201-090000/capabilities/pay.md",
            include_bytes!("../../../tests/fixtures/format-plus-one/removed/copy.md"),
        );
    }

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

        let result = write_vault_bytes_after_validation(
            &vault.to_string_lossy(),
            ".ontology-atlas/project-sources.json",
            b"inside-new",
            None,
            Over::Bytes(b"inside-old"),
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

    /// The folder is resolved inside the vault, then swapped for a junction to a folder outside
    /// before the write opens it: the write is refused, and nothing reaches the outside folder.
    #[cfg(windows)]
    #[test]
    fn on_windows_a_junction_swapped_in_after_the_check_is_refused_outside() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path();
        let vault = base.join("vault");
        let notes = vault.join("notes");
        let original_notes = vault.join("notes-original");
        let outside = base.join("outside");
        std::fs::create_dir_all(&notes).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(notes.join("kept.md"), "inside").unwrap();

        let result = write_vault_bytes_after_validation(
            &vault.to_string_lossy(),
            "notes/new.md",
            b"carried",
            None,
            Over::NewFile,
            || {
                std::fs::rename(&notes, &original_notes).unwrap();
                let made = std::process::Command::new("cmd")
                    .args(["/C", "mklink", "/J"])
                    .arg(&notes)
                    .arg(&outside)
                    .output()
                    .unwrap();
                assert!(made.status.success(), "{made:?}");
            },
        );

        let reached: Vec<_> = std::fs::read_dir(&outside)
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        std::fs::remove_dir(&notes).ok();
        assert!(
            reached.is_empty(),
            "the write followed the junction outside the vault: {reached:?}"
        );
        assert_eq!(
            result,
            Err("resolved path must stay inside the selected vault".to_string())
        );
        assert!(!original_notes.join("new.md").exists());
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
            &vault.to_string_lossy(),
            ".ontology-atlas/new-dir",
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

        write_vault_bytes_after_validation(
            &vault.to_string_lossy(),
            "note.md",
            b"inside-new",
            None,
            Over::Bytes(b"outside"),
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

    /// Two saves made from one text can run at once. One lands whole and the other is told that the
    /// file changed: neither is dropped in silence, and no temporary file is left behind.
    #[test]
    fn of_two_saves_made_from_one_text_at_once_one_lands_and_the_other_is_told() {
        let dir = scratch("concurrent-write");
        std::fs::create_dir_all(&dir).unwrap();
        let root = dir.to_string_lossy().into_owned();
        let first = "A".repeat(512 * 1024);
        let second = "B".repeat(512 * 1024);
        std::fs::write(dir.join("note.md"), "as read").unwrap();
        let mut before = String::from("as read");
        for _ in 0..8 {
            let save = |content: &str| {
                super::write_vault_text_file(
                    root.clone(),
                    "note.md".into(),
                    content.into(),
                    SaveOver::Text(before.clone()),
                )
            };
            let (a, b) = tauri::async_runtime::block_on(futures_util::future::join(
                save(&first),
                save(&second),
            ));
            assert_ne!(a.is_ok(), b.is_ok(), "both were told the same");
            let landed = std::fs::read_to_string(dir.join("note.md")).unwrap();
            assert_eq!(landed, if a.is_ok() { &*first } else { &*second });
            before = String::from("as read");
            std::fs::write(dir.join("note.md"), &before).unwrap();
        }
        assert_eq!(names_in(&dir), ["note.md"]);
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
        let read = crate::read::read_vault_text_file(
            vault.to_string_lossy().into_owned(),
            "note.md".into(),
        )
        .unwrap();
        let expected = super::reading(read.last_modified()).milliseconds();
        assert_eq!(expected, 978_307_200_000.0);

        let refused = write_vault_bytes_after_validation(
            &vault.to_string_lossy(),
            "note.md",
            b"my save",
            None,
            Over::ReadAt(expected),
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

        write_vault_bytes_after_validation(
            &vault.to_string_lossy(),
            "note.md",
            b"my save",
            None,
            Over::ReadAt(978_307_260_000.0),
            || {},
        )
        .unwrap();
        assert_eq!(std::fs::read_to_string(&note).unwrap(), "my save");

        std::fs::remove_file(&note).unwrap();
        let gone = write_vault_bytes_after_validation(
            &vault.to_string_lossy(),
            "note.md",
            b"my save",
            None,
            Over::ReadAt(978_307_260_000.0),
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
        use crate::test_folder::rewrite_keeping_its_time;
        let vault = scratch("kept-text");
        std::fs::create_dir_all(&vault).unwrap();
        let note = vault.join("note.md");
        std::fs::write(&note, "as read").unwrap();
        let save = |after_validation: &dyn Fn()| {
            write_vault_bytes_after_validation(
                &vault.to_string_lossy(),
                "note.md",
                b"my save",
                None,
                Over::Bytes(b"as read"),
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

    /// A caller that answers a conflict in its own words gets it as its type from a stale save and
    /// a stale removal, so a reworded sentence cannot pass a conflict off as another failure; the
    /// page's commands still get the sentence, and a failure that is no conflict stays words.
    #[test]
    fn a_stale_save_or_removal_answers_the_conflict_as_its_type() {
        use tauri::async_runtime::block_on;
        let vault = scratch("typed-conflict");
        std::fs::create_dir_all(&vault).unwrap();
        let root = vault.to_string_lossy().into_owned();
        std::fs::write(vault.join("note.md"), "edited since").unwrap();
        let over = || SaveOver::Text("as read".into());

        let save = block_on(write_vault_text_file_checked(
            root.clone(),
            "note.md".into(),
            "my save".into(),
            over(),
        ));
        let Err(CheckedWriteError::Conflict(conflict)) = save else {
            panic!("a stale save is a conflict: {save:?}");
        };
        assert_eq!(conflict.slug, "note.md");
        let removal = block_on(remove_vault_entry_checked(
            root.clone(),
            "note.md".into(),
            over(),
        ));
        assert!(
            matches!(removal, Err(CheckedWriteError::Conflict(_))),
            "{removal:?}"
        );
        assert_eq!(
            std::fs::read_to_string(vault.join("note.md")).unwrap(),
            "edited since"
        );

        let words = block_on(write_vault_text_file(
            root.clone(),
            "note.md".into(),
            "my save".into(),
            over(),
        ))
        .unwrap_err();
        assert!(words.starts_with("Vault conflict:"), "{words}");
        let not_a_conflict = block_on(remove_vault_entry_checked(root, String::new(), over()));
        assert!(
            matches!(not_a_conflict, Err(CheckedWriteError::Other(_))),
            "{not_a_conflict:?}"
        );
    }

    /// A new file is made only where the name is still free: a file that appeared there since the
    /// caller looked is a conflict and kept, never emptied.
    #[test]
    fn a_new_file_is_refused_where_a_file_appeared_since_the_name_was_free() {
        let vault = scratch("create-new");
        std::fs::create_dir_all(&vault).unwrap();
        let note = vault.join("note.md");
        let create = |after_validation: &dyn Fn()| {
            write_vault_bytes_after_validation(
                &vault.to_string_lossy(),
                "note.md",
                b"",
                None,
                Over::NewFile,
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

    /// The same between the last check and the rename: the rename itself refuses the taken name.
    #[test]
    fn a_new_file_never_replaces_one_made_after_the_last_check() {
        let vault = scratch("create-new-late");
        std::fs::create_dir_all(&vault).unwrap();
        let note = vault.join("note.md");
        let theirs = note.clone();
        // Point 0 is before the last check, 1 after it.
        let other = crate::another_writer::AnotherWriter::at(&vault, 1, move || {
            std::fs::write(&theirs, "their new note").unwrap();
        });

        let refused = super::write_vault_text_file_blocking(
            vault.to_string_lossy().into_owned(),
            "note.md".into(),
            "mine",
            Over::NewFile,
        )
        .unwrap_err();

        assert!(other.came());
        assert!(refused.starts_with("Vault conflict:"), "{refused}");
        assert_eq!(std::fs::read_to_string(&note).unwrap(), "their new note");
        assert_eq!(names_in(&vault), ["note.md"], "a temporary was left");
    }

    /// The byte check reads an open file and the rename replaces whatever the name then holds. A
    /// file renamed over the name while the check reads, as a sync client or an editor saves,
    /// holds an edit the check never read, so the save is refused and that file kept. On Unix the
    /// edit keeps the old file's length and time, so only the file's identity tells it apart.
    #[cfg(any(unix, windows))]
    #[test]
    fn a_file_renamed_over_the_name_while_the_check_reads_is_a_conflict() {
        use super::AFTER_THE_BYTE_CHECK_OPENS;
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
                &vault.to_string_lossy(),
                "note.md",
                b"my save",
                None,
                Over::Bytes(b"as read"),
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
        let base = scratch("kept-text-link");
        let vault = base.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        let note = vault.join("note.md");
        let outside = base.join("outside.md");
        std::fs::write(&note, "as read").unwrap();
        std::fs::write(&outside, "as read").unwrap();

        let refused = write_vault_bytes_after_validation(
            &vault.to_string_lossy(),
            "note.md",
            b"my save",
            None,
            Over::Bytes(b"as read"),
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
        let base = scratch("kept-text-windows-link");
        let vault = base.join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        let note = vault.join("note.md");
        let outside = base.join("outside.md");
        std::fs::write(&note, "as read").unwrap();
        std::fs::write(&outside, "as read").unwrap();
        let planted = std::cell::Cell::new(false);

        let refused = write_vault_bytes_after_validation(
            &vault.to_string_lossy(),
            "note.md",
            b"my save",
            None,
            Over::Bytes(b"as read"),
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
        use std::os::unix::fs::FileTypeExt;

        let vault = scratch("kept-text-fifo");
        std::fs::create_dir_all(&vault).unwrap();
        let note = vault.join("note.md");
        std::fs::write(&note, "as read").unwrap();

        let refused = write_vault_bytes_after_validation(
            &vault.to_string_lossy(),
            "note.md",
            b"my save",
            None,
            Over::Bytes(b"as read"),
            || {
                std::fs::remove_file(&note).unwrap();
                confined_files::directory_handles::make_fifo(&note);
            },
        )
        .unwrap_err();

        assert!(refused.starts_with("Vault conflict:"), "{refused}");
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
                SaveOver::Text(expected.into()),
            ))
        };
        let read = crate::read::read_vault_text_file(root.clone(), "note.md".into()).unwrap();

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

        let refused = write_vault_bytes_after_validation(
            &vault.to_string_lossy(),
            "locked.md",
            b"replaced",
            None,
            Over::Bytes(b"locked text"),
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
        write_vault_bytes_after_validation(
            &vault.to_string_lossy(),
            &name,
            b"long",
            None,
            Over::NewFile,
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
                SaveOver::NewFile,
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
            SaveOver::NewFile,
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
}
