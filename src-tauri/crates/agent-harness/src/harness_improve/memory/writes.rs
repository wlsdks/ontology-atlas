//! Keep and Undo, the only writes Harness Improve makes (`d73dd377`). Keep creates the note with
//! `create_entry_atomically`, then appends the index line by the swap write, index last; Undo
//! reverses in that order. The swap write keeps a version, swaps the new file in with
//! `RENAME_SWAP`, and swaps back when the file it took out is not the one it read. A note is moved
//! into the versions folder only while its bytes are still Atlas's; an edited note is never moved.

use super::super::contract::{KeepWrite, Kind, WriteError, unix_ms};
use super::index::{self, MEMORY_INDEX};
use super::note;
use confined_files::directory_handles::{
    Refusal, create_new_file_at, entry_names, open_file_at, remove_file_at,
};
use confined_files::folder_entries::{create_entry_atomically, create_first_free_entry_with};
use rustix::fs::RenameFlags;
use std::ffi::{CStr, CString};
use std::fs::{File, Permissions};
use std::io::{self, Read, Write};
use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::time::SystemTime;

/// Versions older than this are pruned at the next Keep or Undo.
pub const VERSION_DAYS: u64 = 90;
const DAY_MS: u64 = 24 * 60 * 60 * 1000;
/// Notes and indexes past this are not Atlas's to read whole.
const READ_MAX_BYTES: u64 = 16 * 1024 * 1024;
/// Names tried in the versions folder for one instant.
const VERSION_NAME_TRIES: u64 = 64;

/// Steps a test can act between; the app passes `NoPause`.
pub(crate) trait Pause {
    /// After the note is created and before the index is written.
    fn between_note_and_index(&mut self) {}
    /// After a note's bytes are found to be Atlas's and before it is moved into the versions folder.
    fn between_hash_and_retire(&mut self) {}
}

pub(crate) struct NoPause;
impl Pause for NoPause {}

fn c_name(name: &str) -> Result<CString, WriteError> {
    CString::new(name).map_err(|_| WriteError::WriteFailed)
}

fn failed<E>(_error: E) -> WriteError {
    WriteError::WriteFailed
}

fn open_folder(path: &Path) -> Result<File, WriteError> {
    confined_files::folder_entries::open_absolute_directory_no_follow(path).map_err(failed)
}

/// The versions folder, created 0700 when missing; a link there is refused.
fn open_versions(path: &Path) -> Result<File, WriteError> {
    use std::os::unix::fs::DirBuilderExt;
    std::fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(path)
        .map_err(failed)?;
    open_folder(path)
}

/// A regular file's bytes and mode, `None` when the name is free; a link or folder is an error.
fn read_entry(parent: &File, name: &CStr) -> io::Result<Option<(Vec<u8>, u32)>> {
    use std::os::unix::fs::MetadataExt;
    let file = match open_file_at(parent, name) {
        Ok(file) => file,
        Err((Refusal::Missing, _)) => return Ok(None),
        Err((_, error)) => return Err(error),
    };
    let metadata = file.metadata()?;
    if !metadata.is_file() || metadata.len() > READ_MAX_BYTES {
        return Err(io::Error::other("not a regular file Atlas can read whole"));
    }
    let mut bytes = Vec::new();
    file.take(READ_MAX_BYTES).read_to_end(&mut bytes)?;
    Ok(Some((bytes, metadata.mode() & 0o7777)))
}

/// `<ms>-<n>-<name>` names, newest instant first, for the versions folder.
fn version_names(at_ms: u64, name: &str) -> impl Iterator<Item = CString> + '_ {
    (0..VERSION_NAME_TRIES).filter_map(move |n| CString::new(format!("{at_ms}-{n}-{name}")).ok())
}

/// Saves `bytes` as a new 0600 version of `name`; returns the version's file name.
fn save_version(versions: &File, name: &str, bytes: &[u8]) -> Result<String, WriteError> {
    let created = create_first_free_entry_with(
        versions,
        version_names(unix_ms(SystemTime::now()), name),
        0o600,
        |file| file.write_all(bytes),
    )
    .map_err(failed)?;
    let ((), version) = created.ok_or(WriteError::WriteFailed)?;
    Ok(version.to_string_lossy().into_owned())
}

/// The instant in a version's name, when it is one [`version_names`] gives a file this build
/// saves; `None` for any other, such as a newer Atlas's.
fn version_instant(version: &CStr) -> Option<u64> {
    let mut parts = version.to_str().ok()?.splitn(3, '-');
    let (at, number, name) = (parts.next()?, parts.next()?, parts.next()?);
    let is_saved_here =
        name == MEMORY_INDEX || Kind::ALL.iter().any(|kind| kind.note_file() == name);
    let is_tried = number
        .parse::<u64>()
        .is_ok_and(|number| number < VERSION_NAME_TRIES);
    (is_saved_here && is_tried).then(|| at.parse().ok())?
}

/// Removes versions older than `VERSION_DAYS` by the instant in their names.
pub fn prune_versions(versions: &Path, now_ms: u64) {
    let Ok(folder) = open_folder(versions) else {
        return;
    };
    let Ok(names) = entry_names(&folder) else {
        return;
    };
    let cutoff = now_ms.saturating_sub(VERSION_DAYS * DAY_MS);
    let stale: Vec<CString> = names
        .filter_map(Result::ok)
        .filter(|name| version_instant(name).is_some_and(|at| at < cutoff))
        .collect();
    for name in stale {
        let _ = remove_file_at(&folder, &name);
    }
}

enum Retired {
    Moved,
    Missing,
    Edited,
}

/// Moves `name` from `parent` into the versions folder only while its SHA-256 is `expected`. The
/// moved file is hashed again, so a write that landed between the first hash and the rename sends
/// the note back under its name.
fn retire(
    parent: &File,
    name: &CStr,
    expected: &str,
    versions: &File,
    pause: &mut dyn Pause,
) -> io::Result<Retired> {
    let bytes = match read_entry(parent, name) {
        Ok(Some((bytes, _))) => bytes,
        Ok(None) => return Ok(Retired::Missing),
        Err(_) => return Ok(Retired::Edited),
    };
    if index::sha256_hex(&bytes) != expected {
        return Ok(Retired::Edited);
    }
    pause.between_hash_and_retire();
    let shown = name.to_string_lossy().into_owned();
    for version in version_names(unix_ms(SystemTime::now()), &shown) {
        match rustix::fs::renameat_with(parent, name, versions, &version, RenameFlags::NOREPLACE) {
            Ok(()) => {
                let moved = read_entry(versions, &version).ok().flatten();
                if moved.is_some_and(|(now, _)| index::sha256_hex(&now) == expected) {
                    return Ok(Retired::Moved);
                }
                rustix::fs::renameat_with(
                    versions,
                    &version,
                    parent,
                    name,
                    RenameFlags::NOREPLACE,
                )?;
                return Ok(Retired::Edited);
            }
            Err(rustix::io::Errno::EXIST) => {}
            Err(rustix::io::Errno::XDEV) => {
                // Another volume: copy, then remove the note only if it is still Atlas's.
                let copied = create_first_free_entry_with(
                    versions,
                    std::iter::once(version),
                    0o600,
                    |file| file.write_all(&bytes),
                )
                .map_err(io::Error::other)?;
                if copied.is_none() {
                    continue;
                }
                return match read_entry(parent, name)? {
                    Some((now, _)) if now == bytes => {
                        remove_file_at(parent, name)?;
                        Ok(Retired::Moved)
                    }
                    Some(_) => Ok(Retired::Edited),
                    None => Ok(Retired::Missing),
                };
            }
            Err(error) => return Err(error.into()),
        }
    }
    Err(io::Error::other("no free version name"))
}

enum Swap {
    Done,
    Changed,
}

/// Swaps `new` in for the index with `RENAME_SWAP`, then checks that what came out is `old`;
/// when it is not, swaps back and leaves the other writer's file in place.
fn swap_index(folder: &File, old: &[u8], mode: u32, new: &[u8]) -> io::Result<Swap> {
    let index_name = CString::new(MEMORY_INDEX).map_err(io::Error::other)?;
    let temporary = CString::new(confined_files::next_atomic_temporary_name(MEMORY_INDEX))
        .map_err(io::Error::other)?;
    let mut file = create_new_file_at(folder, temporary.as_c_str(), 0o600)?;
    let filled = (|| {
        file.write_all(new)?;
        file.set_permissions(Permissions::from_mode(mode))?;
        file.sync_all()
    })();
    if let Err(error) = filled {
        let _ = remove_file_at(folder, &temporary);
        return Err(error);
    }
    if let Err(error) = rustix::fs::renameat_with(
        folder,
        &temporary,
        folder,
        &index_name,
        RenameFlags::EXCHANGE,
    ) {
        let _ = remove_file_at(folder, &temporary);
        return Err(error.into());
    }
    let taken_out = read_entry(folder, &temporary).ok().flatten();
    if taken_out.as_ref().is_some_and(|(bytes, _)| bytes == old) {
        remove_file_at(folder, &temporary)?;
        let _ = folder.sync_all();
        return Ok(Swap::Done);
    }
    match rustix::fs::renameat_with(
        folder,
        &temporary,
        folder,
        &index_name,
        RenameFlags::EXCHANGE,
    ) {
        Ok(()) => {
            remove_file_at(folder, &temporary)?;
            Ok(Swap::Changed)
        }
        // The other writer's file stays under the temporary name rather than be removed.
        Err(error) => {
            log::warn!("harness improve: could not swap the memory index back");
            Err(error.into())
        }
    }
}

/// Whether a name in `folder` holds `kind`.
fn note_exists(folder: &File, kind: Kind) -> Result<bool, WriteError> {
    use std::os::unix::ffi::OsStrExt;
    let names = entry_names(folder).map_err(failed)?;
    for name in names {
        let name = name.map_err(failed)?;
        if index::names_note(std::ffi::OsStr::from_bytes(name.to_bytes()), kind) {
            return Ok(true);
        }
    }
    Ok(false)
}

pub(crate) fn keep_with(
    memory_folder: &Path,
    versions: &Path,
    kind: Kind,
    locale: &str,
    managed: bool,
    index_sha256: Option<&str>,
    pause: &mut dyn Pause,
) -> Result<KeepWrite, WriteError> {
    if managed {
        return Err(WriteError::Managed);
    }
    let text = note::note_text(kind, locale).ok_or(WriteError::WriteFailed)?;
    let contents = note::note_contents(&text);
    let line = note::index_line(kind, &text);
    let folder = open_folder(memory_folder)?;
    let index_name = c_name(MEMORY_INDEX)?;
    let note_name = c_name(kind.note_file())?;

    let before = read_entry(&folder, &index_name).map_err(failed)?;
    // The index the check read, or its absence, is the only one a Keep may change.
    let read_now = before.as_ref().map(|(bytes, _)| index::sha256_hex(bytes));
    if read_now.as_deref() != index_sha256 {
        return Err(WriteError::ChangedSince);
    }
    if note_exists(&folder, kind)? {
        return Err(WriteError::Held);
    }
    let old = before
        .as_ref()
        .map_or(&[][..], |(bytes, _)| bytes.as_slice());
    let added = note::appended(old, &line);
    if index::reaches_limit(index::line_count(old), old.len() as u64, added.len() as u64) {
        return Err(WriteError::Held);
    }

    let versions_folder = open_versions(versions)?;
    prune_versions(versions, unix_ms(SystemTime::now()));
    let index_version = match &before {
        Some((bytes, _)) => save_version(&versions_folder, MEMORY_INDEX, bytes)?,
        None => String::new(),
    };

    if !create_entry_atomically(&folder, &note_name, &contents, 0o600).map_err(failed)? {
        return Err(WriteError::Held);
    }
    let note_sha256 = index::sha256_hex(contents.as_bytes());
    pause.between_note_and_index();

    let new = match &before {
        None => added.clone(),
        Some((bytes, _)) => [bytes.as_slice(), &added].concat(),
    };
    let written = match &before {
        None => create_entry_atomically(
            &folder,
            &index_name,
            std::str::from_utf8(&added).map_err(failed)?,
            0o600,
        )
        .map(|created| if created { Swap::Done } else { Swap::Changed })
        .map_err(io::Error::other),
        Some((bytes, mode)) => swap_index(&folder, bytes, *mode, &new),
    };
    let refusal = match written {
        Ok(Swap::Done) => None,
        Ok(Swap::Changed) => Some(WriteError::ChangedSince),
        Err(_) => Some(WriteError::WriteFailed),
    };
    if let Some(refusal) = refusal {
        // Both files end as before only when the note went; otherwise say why it stayed.
        return Err(
            match retire(&folder, &note_name, &note_sha256, &versions_folder, pause) {
                Ok(Retired::Moved | Retired::Missing) => refusal,
                Ok(Retired::Edited) => WriteError::NoteEdited,
                Err(_) => WriteError::WriteFailed,
            },
        );
    }
    Ok(KeepWrite {
        memory_folder: memory_folder.to_path_buf(),
        note_file: kind.note_file().to_owned(),
        note_sha256,
        index_line: line,
        index_version,
        bytes_added: added.len() as u64,
        index_sha256: index::sha256_hex(&new),
    })
}

/// A Keep the app ended inside, between its note, its index line and the ledger: `Some` with what
/// it wrote when the index holds Atlas's line, else its note retired while its bytes are still
/// Atlas's (an edited note is the person's and stays) and `None`.
pub(crate) fn settle_with(
    memory_folder: &Path,
    versions: &Path,
    kind: Kind,
    locale: &str,
    pause: &mut dyn Pause,
) -> Result<Option<KeepWrite>, WriteError> {
    let text = note::note_text(kind, locale).ok_or(WriteError::WriteFailed)?;
    let contents = note::note_contents(&text);
    let line = note::index_line(kind, &text);
    let note_sha256 = index::sha256_hex(contents.as_bytes());
    let folder = match open_folder(memory_folder) {
        Ok(folder) => folder,
        // A folder gone holds no note to reverse.
        Err(_) if std::fs::symlink_metadata(memory_folder).is_err() => return Ok(None),
        Err(error) => return Err(error),
    };
    let index_name = c_name(MEMORY_INDEX)?;
    let note_name = c_name(kind.note_file())?;
    if let Some((bytes, _)) = read_entry(&folder, &index_name).map_err(failed)?
        && bytes
            .split(|byte| *byte == b'\n')
            .any(|current| index::same_line(current, &line))
    {
        return Ok(Some(KeepWrite {
            memory_folder: memory_folder.to_path_buf(),
            note_file: kind.note_file().to_owned(),
            note_sha256,
            bytes_added: note::appended(&[], &line).len() as u64,
            index_line: line,
            index_version: String::new(),
            index_sha256: index::sha256_hex(&bytes),
        }));
    }
    let versions_folder = open_versions(versions)?;
    match retire(&folder, &note_name, &note_sha256, &versions_folder, pause) {
        Ok(Retired::Moved | Retired::Missing | Retired::Edited) => Ok(None),
        Err(_) => Err(WriteError::WriteFailed),
    }
}

/// The index with Atlas's line removed: the saved version when the index is exactly what Keep
/// left, else the index less the last line equal to Atlas's. `None` when that line is gone.
fn without_line(current: &[u8], write: &KeepWrite, version: Option<&[u8]>) -> Option<Vec<u8>> {
    if let Some(before) = version {
        let mut kept = before.to_vec();
        kept.extend_from_slice(&note::appended(before, &write.index_line));
        if kept == current {
            return Some(before.to_vec());
        }
    }
    let mut lines: Vec<&[u8]> = current.split_inclusive(|byte| *byte == b'\n').collect();
    let at = lines.iter().rposition(|line| {
        let line = line.strip_suffix(b"\n").unwrap_or(line);
        index::same_line(line, &write.index_line)
    })?;
    let removed = lines.remove(at);
    let mut out: Vec<u8> = lines.concat();
    if at == lines.len() && !removed.ends_with(b"\n") && out.ends_with(b"\n") {
        out.pop();
    }
    Some(out)
}

#[expect(
    clippy::option_option,
    reason = "the outer None is not asked or not read, the inner None is asked and empty"
)]
/// What an Undo did: its answer, and the index it left when it changed the index, `Some(None)`
/// when Keep had made the index and Undo took it away. An edited note (`noteEdited`) still leaves
/// the index restored.
#[derive(Debug, Clone, PartialEq)]
pub struct Undone {
    pub result: Result<(), WriteError>,
    pub index_left: Option<Option<String>>,
}

pub(crate) fn undo_reporting_with(
    write: &KeepWrite,
    versions: &Path,
    pause: &mut dyn Pause,
) -> Undone {
    let mut index_left = None;
    let result = undo_steps(write, versions, pause, &mut index_left);
    Undone { result, index_left }
}

#[expect(
    clippy::option_option,
    reason = "the outer None is not asked or not read, the inner None is asked and empty"
)]
fn undo_steps(
    write: &KeepWrite,
    versions: &Path,
    pause: &mut dyn Pause,
    index_left: &mut Option<Option<String>>,
) -> Result<(), WriteError> {
    let atlas_note = Kind::ALL
        .iter()
        .any(|kind| kind.note_file() == write.note_file);
    if write.index_line.is_empty() || !atlas_note {
        return Err(WriteError::WriteFailed);
    }
    let folder = open_folder(&write.memory_folder)?;
    let versions_folder = open_versions(versions)?;
    let index_name = c_name(MEMORY_INDEX)?;
    let note_name = c_name(&write.note_file)?;
    let Some((current, mode)) =
        read_entry(&folder, &index_name).map_err(|_| WriteError::UndoChanged)?
    else {
        return Err(WriteError::UndoChanged);
    };
    let version = c_name(&write.index_version)
        .ok()
        .filter(|_| !write.index_version.is_empty() && !write.index_version.contains('/'))
        .and_then(|name| read_entry(&versions_folder, &name).ok().flatten())
        .map(|(bytes, _)| bytes);
    let created_by_keep =
        write.index_version.is_empty() && current == note::appended(&[], &write.index_line);
    if created_by_keep {
        // Keep made the index; Undo leaves no index, the file kept as a version.
        match retire(
            &folder,
            &index_name,
            &index::sha256_hex(&current),
            &versions_folder,
            pause,
        ) {
            Ok(Retired::Moved) => *index_left = Some(None),
            Ok(_) => return Err(WriteError::UndoChanged),
            Err(_) => return Err(WriteError::WriteFailed),
        }
    } else {
        let restored =
            without_line(&current, write, version.as_deref()).ok_or(WriteError::UndoChanged)?;
        save_version(&versions_folder, MEMORY_INDEX, &current)?;
        match swap_index(&folder, &current, mode, &restored) {
            Ok(Swap::Done) => *index_left = Some(Some(index::sha256_hex(&restored))),
            Ok(Swap::Changed) => return Err(WriteError::UndoChanged),
            Err(_) => return Err(WriteError::WriteFailed),
        }
    }
    prune_versions(versions, unix_ms(SystemTime::now()));
    match retire(
        &folder,
        &note_name,
        &write.note_sha256,
        &versions_folder,
        pause,
    ) {
        Ok(Retired::Moved | Retired::Missing) => Ok(()),
        Ok(Retired::Edited) => Err(WriteError::NoteEdited),
        Err(_) => Err(WriteError::WriteFailed),
    }
}
