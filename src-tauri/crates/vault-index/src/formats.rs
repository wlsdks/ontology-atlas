//! Where a vault's index folders live over time: one format folder per index format under the
//! top folder, its `last-opened` stamp, the shared path builds before format folders used, and the
//! sweeps that remove an index once nothing opens it (`docs/architecture/detail/persistence.md`
//! 2.1, Q53).

use crate::lifecycle::{
    META_LAST_USED_MS, META_VAULT_PATH, OS_LITTER, ROWS_FILE, SEARCH, SEARCH_FILE, VECTORS_FILE,
    delete_locked, index_folders, is_index_folder, read_meta, remove_if_present, store_path,
    try_lock_writer, try_lock_writer_making_lock,
};
use rusqlite::{Connection, OpenFlags};
use std::ffi::OsStr;
use std::fs::{self, OpenOptions};
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// In each format folder, touched whenever a build of that format opens an index in it; the age
/// another build judges the folder by (Q53).
const OPENED_STAMP: &str = "last-opened";

/// How long another build's indexes stay unopened before this build removes them (Q53): long
/// enough for a month on a beta, short enough that an index is not kept twice for long.
pub(crate) const OTHER_BUILD_UNOPENED_AFTER: Duration = Duration::from_hours(720);

pub(crate) fn stamp_opened(format_folder: &Path) -> io::Result<()> {
    OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .open(format_folder.join(OPENED_STAMP))?
        .set_modified(SystemTime::now())
}

/// Moves in the index a build from before format folders kept at the shared path, when it is an
/// index folder of this build's versions and no writer holds it.
pub(crate) fn adopt_earlier_index(dir: &Path) {
    let Some(earlier) = crate::location::earlier_shared_dir(dir) else {
        return;
    };
    if !is_index_folder(&earlier) || !holds_this_builds_versions(&earlier) {
        return;
    }
    // A writer of the earlier build holding the lock keeps its folder; this build makes its own.
    let Ok(Some(lock)) = try_lock_writer(&earlier) else {
        return;
    };
    drop(lock);
    let _ = fs::rename(&earlier, dir);
}

/// Whether each store file in `dir` carries the `user_version` this build writes.
fn holds_this_builds_versions(dir: &Path) -> bool {
    [&SEARCH, &crate::rows::ROWS, &crate::vectors::VECTORS]
        .iter()
        .all(|store| {
            let path = store_path(dir, store);
            !path.exists()
                || Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_ONLY)
                    .and_then(|conn| {
                        conn.query_row("PRAGMA user_version", [], |row| row.get::<_, i32>(0))
                    })
                    .is_ok_and(|version| version == store.version)
        })
}

/// Every format folder under `top`: a real directory, never a link, named by a number.
pub(crate) fn format_folders(top: &Path) -> Vec<PathBuf> {
    fs::read_dir(top).map_or_default(|entries| {
        entries
            .flatten()
            .filter(|entry| {
                entry.file_type().is_ok_and(|kind| kind.is_dir())
                    && entry.file_name().to_str().is_some_and(|name| {
                        !name.is_empty() && name.bytes().all(|byte| byte.is_ascii_digit())
                    })
            })
            .map(|entry| entry.path())
            .collect()
    })
}

/// Every folder that holds vault key folders: each format folder, and the top folder itself, where
/// builds before format folders kept them.
pub(crate) fn every_parent(top: &Path) -> Vec<PathBuf> {
    let mut parents = format_folders(top);
    parents.push(top.to_path_buf());
    parents
}

/// Where any build keeps the index of the vault whose key folder is named `key`.
pub(crate) fn every_copy(top: &Path, key: &OsStr) -> Vec<PathBuf> {
    every_parent(top)
        .into_iter()
        .map(|parent| parent.join(key))
        .collect()
}

/// Removes a format folder that holds nothing but its stamp and OS litter.
pub(crate) fn remove_if_emptied(format_folder: &Path) {
    if only_index_folders(format_folder).is_some_and(|vaults| vaults.is_empty()) {
        for litter in OS_LITTER {
            let _ = remove_if_present(&format_folder.join(litter));
        }
        let _ = remove_if_present(&format_folder.join(OPENED_STAMP));
        let _ = fs::remove_dir(format_folder);
    }
}

/// The index holds each document's words, so it should not outlive its use: a folder opened at
/// least every two weeks keeps its index, and one left longer pays one rebuild (seconds, even at
/// 50,000 files) when it is opened again.
pub(crate) const UNUSED_AFTER: Duration = Duration::from_hours(336);

/// Deletes the index of every vault whose folder is confirmed gone or that was not opened for
/// `UNUSED_AFTER`, then what other builds left beside this build's folder and no build opened for
/// `OTHER_BUILD_UNOPENED_AFTER`. A folder whose lock is held (a build or delete is running) is
/// skipped, and an index that cannot be read is kept: neither is evidence that it is unused.
pub(crate) fn sweep_orphans(root: &Path, now: SystemTime) -> usize {
    let mut removed = sweep_unused(root, now, UNUSED_AFTER);
    if let Some(top) = root.parent() {
        removed += sweep_unused(top, now, OTHER_BUILD_UNOPENED_AFTER);
        removed += sweep_other_formats(top, root, now);
    }
    removed
}

fn sweep_unused(root: &Path, now: SystemTime, after: Duration) -> usize {
    let mut removed = 0;
    for dir in index_folders(root) {
        let Ok(Some(lock)) = try_lock_writer(&dir) else {
            continue;
        };
        if is_stale(&dir, now, after) && delete_locked(&dir, lock).is_ok() && !dir.exists() {
            removed += 1;
        }
    }
    removed
}

/// Stale when the vault folder is gone or every index file says it was last used more than
/// `after` ago; a folder holding only `rows.sqlite` or `vectors.sqlite` is judged by it.
fn is_stale(dir: &Path, now: SystemTime, after: Duration) -> bool {
    let recorded: Vec<(String, Option<String>)> = [SEARCH_FILE, ROWS_FILE, VECTORS_FILE]
        .iter()
        .filter_map(|file| {
            let conn = Connection::open_with_flags(
                dir.join(file),
                OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
            )
            .ok()?;
            let vault = read_meta(&conn, META_VAULT_PATH).ok()??;
            Some((vault, read_meta(&conn, META_LAST_USED_MS).ok()?))
        })
        .collect();
    let Some((vault, _)) = recorded.first() else {
        return false;
    };
    let vault_gone =
        fs::symlink_metadata(vault).is_err_and(|error| error.kind() == io::ErrorKind::NotFound);
    let last_used = recorded
        .iter()
        .filter_map(|(_, used)| used.as_deref()?.parse::<u64>().ok())
        .max();
    let unused_for = last_used
        .map(|ms| SystemTime::UNIX_EPOCH + Duration::from_millis(ms))
        .and_then(|used| now.duration_since(used).ok());
    vault_gone || unused_for.is_some_and(|age| age > after)
}

/// Removes each other format's folder whose stamp says no build opened it for
/// `OTHER_BUILD_UNOPENED_AFTER`, when it holds only its stamp, OS litter and index folders. Its
/// files are another build's, so none is opened: their age is the stamp's. Each index folder goes
/// under its writer lock, as this build's own do.
fn sweep_other_formats(top: &Path, own: &Path, now: SystemTime) -> usize {
    let mut removed = 0;
    for folder in format_folders(top) {
        if folder == own || !unopened_since(&folder, now) {
            continue;
        }
        let Some(vaults) = only_index_folders(&folder) else {
            continue;
        };
        for vault in &vaults {
            let Ok(Some(lock)) = try_lock_writer_making_lock(vault) else {
                continue;
            };
            if delete_locked(vault, lock).is_ok() && !vault.exists() {
                removed += 1;
            }
        }
        remove_if_emptied(&folder);
    }
    removed
}

fn unopened_since(format_folder: &Path, now: SystemTime) -> bool {
    fs::symlink_metadata(format_folder.join(OPENED_STAMP))
        .and_then(|meta| meta.modified())
        .ok()
        .and_then(|opened| now.duration_since(opened).ok())
        .is_some_and(|age| age > OTHER_BUILD_UNOPENED_AFTER)
}

/// The index folders of a format folder, when everything else in it is its stamp or OS litter.
fn only_index_folders(format_folder: &Path) -> Option<Vec<PathBuf>> {
    let mut vaults = Vec::new();
    for entry in fs::read_dir(format_folder).ok()?.flatten() {
        let path = entry.path();
        let name = entry.file_name();
        let name = name.to_str()?;
        let own_file = entry.file_type().is_ok_and(|kind| kind.is_file())
            && (name == OPENED_STAMP || OS_LITTER.contains(&name));
        if own_file {
            continue;
        }
        if !is_index_folder(&path) {
            return None;
        }
        vaults.push(path);
    }
    Some(vaults)
}
