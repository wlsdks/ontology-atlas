//! Creating, checking, setting aside, discarding and deleting a vault's index files. Every path
//! that finds the index missing, older, newer or damaged ends in the same first-open code.

use crate::segment::SEGMENTATION_VERSION;
use rusqlite::{Connection, ErrorCode, OpenFlags, OptionalExtension};
use std::fs::{self, File, OpenOptions};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Condvar, Mutex, MutexGuard};
use std::time::{Duration, SystemTime};

pub(crate) const SEARCH_FILE: &str = "search.sqlite";
pub(crate) const ROWS_FILE: &str = "rows.sqlite";
pub(crate) const VECTORS_FILE: &str = "vectors.sqlite";
const LOCK_FILE: &str = "index.lock";
/// Written into every folder this crate creates. Deletion touches only folders that carry it and
/// hold nothing but the files below, so a mistaken index root never costs a person's own folder.
const MARKER_FILE: &str = "vault-index.marker";
const MARKER_TEXT: &str = "vault-index: rebuildable search index; safe to delete\n";
/// In each format folder, touched whenever a build of that format opens an index in it; the age
/// another build judges the folder by (Q53).
const OPENED_STAMP: &str = "last-opened";
const DAMAGED_SUFFIX: &str = ".damaged";
const SQLITE_SIDE_SUFFIXES: [&str; 2] = ["-wal", "-shm"];
/// Files the operating system drops into any folder a person browses; they never block a delete
/// and are removed with the index.
const OS_LITTER: [&str; 3] = [".DS_Store", "Thumbs.db", "desktop.ini"];
const INDEX_FILE_NAMES: [&str; 14] = [
    SEARCH_FILE,
    "search.sqlite-wal",
    "search.sqlite-shm",
    "search.sqlite.damaged",
    ROWS_FILE,
    "rows.sqlite-wal",
    "rows.sqlite-shm",
    "rows.sqlite.damaged",
    VECTORS_FILE,
    "vectors.sqlite-wal",
    "vectors.sqlite-shm",
    "vectors.sqlite.damaged",
    LOCK_FILE,
    MARKER_FILE,
];
const SEARCH_SCHEMA: &str = include_str!("../sql/search.sql");
/// Table layout and segmentation together: either changing means a rebuild, never an `ALTER`.
const TABLES_VERSION: i32 = 1;
pub(crate) const SCHEMA_VERSION: i32 = TABLES_VERSION * 1000 + SEGMENTATION_VERSION as i32;

/// One SQLite file of a vault's index: its name, its tables, and the `user_version` that keeps it.
pub(crate) struct Store {
    pub(crate) file: &'static str,
    pub(crate) schema: &'static str,
    pub(crate) version: i32,
    /// SQLite's page size for a new file; `None` keeps its default.
    pub(crate) page_bytes: Option<i64>,
    /// Whether retiring a file another handle keeps (Windows) resets it in place (`retire_file`).
    pub(crate) reset_in_place: bool,
}

pub(crate) const SEARCH: Store = Store {
    file: SEARCH_FILE,
    schema: SEARCH_SCHEMA,
    version: SCHEMA_VERSION,
    page_bytes: None,
    reset_in_place: false,
};
const BUSY_TIMEOUT: Duration = Duration::from_secs(5);
const WAL_SIZE_LIMIT_BYTES: i64 = 32 * 1024 * 1024;
/// A full pass over 20,000 notes writes as fast with 4 MiB as with 16, and holds 16 MiB less.
const WRITER_CACHE_KIB: i64 = 4 * 1024;

pub(crate) const META_VAULT_PATH: &str = "vault_path";
pub(crate) const META_LAST_USED_MS: &str = "last_used_ms";
/// Present while a writer is between its first and last commit; found at open, the writer died.
pub(crate) const META_WRITING: &str = "writing";

/// What opening had to do before the index could be used.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Repair {
    pub created: bool,
    pub discarded_version: bool,
    pub set_aside_damaged: bool,
}

pub(crate) fn search_path(dir: &Path) -> PathBuf {
    dir.join(SEARCH_FILE)
}

fn store_path(dir: &Path, store: &Store) -> PathBuf {
    dir.join(store.file)
}

fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(suffix);
    PathBuf::from(name)
}

pub(crate) fn is_damage(error: &rusqlite::Error) -> bool {
    matches!(
        error.sqlite_error_code(),
        Some(ErrorCode::DatabaseCorrupt | ErrorCode::NotADatabase)
    )
}

/// Creates the vault's index folder, private to the user account, with its marker, and stamps its
/// format folder as opened. A folder missing here that a build from before format folders left at
/// the shared path, of this build's versions, is moved in rather than rebuilt.
pub(crate) fn create_index_dir(dir: &Path) -> io::Result<()> {
    if let Some(parent) = dir.parent() {
        fs::create_dir_all(parent)?;
        stamp_opened(parent)?;
    }
    if !dir.exists() {
        adopt_earlier_index(dir);
    }
    fs::create_dir_all(dir)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(dir, fs::Permissions::from_mode(0o700))?;
    }
    let marker = dir.join(MARKER_FILE);
    if !marker.is_file() {
        use std::io::Write;
        create_private_file(&marker)?.write_all(MARKER_TEXT.as_bytes())?;
    }
    Ok(())
}

fn stamp_opened(format_folder: &Path) -> io::Result<()> {
    OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .open(format_folder.join(OPENED_STAMP))?
        .set_modified(SystemTime::now())
}

fn adopt_earlier_index(dir: &Path) {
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

fn named_by_key(dir: &Path) -> bool {
    dir.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| {
            name.len() == crate::location::VAULT_KEY_HEX_CHARS
                && name
                    .bytes()
                    .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
        })
        && fs::symlink_metadata(dir).is_ok_and(|meta| meta.is_dir())
}

/// A folder this crate made and may delete: a real directory named by a vault key, carrying the
/// marker, and holding only index file names and OS litter.
pub(crate) fn is_index_folder(dir: &Path) -> bool {
    if !named_by_key(dir) {
        return false;
    }
    if !fs::symlink_metadata(dir.join(MARKER_FILE)).is_ok_and(|meta| meta.is_file()) {
        return false;
    }
    fs::read_dir(dir).is_ok_and(|entries| entries.flatten().all(|entry| is_index_entry(&entry)))
}

/// Whether a folder holds something the index never writes: a folder, or a file of another name.
/// One that is gone holds nothing; one that cannot be listed may hold anything.
pub(crate) fn holds_foreign_entry(dir: &Path) -> bool {
    match fs::read_dir(dir) {
        Ok(entries) => entries.flatten().any(|entry| !is_index_entry(&entry)),
        Err(error) => error.kind() != io::ErrorKind::NotFound,
    }
}

/// A file with an index file name, or OS litter.
fn is_index_entry(entry: &fs::DirEntry) -> bool {
    entry.file_type().is_ok_and(|kind| kind.is_file())
        && entry
            .file_name()
            .to_str()
            .is_some_and(|name| INDEX_FILE_NAMES.contains(&name) || OS_LITTER.contains(&name))
}

/// A folder this crate made (key name and marker) that holds index data, whether or not it may
/// be deleted: what answers searches or reopens, for sizes and for saying when a delete left one
/// in place.
pub(crate) fn holds_index(dir: &Path) -> bool {
    named_by_key(dir)
        && fs::symlink_metadata(dir.join(MARKER_FILE)).is_ok_and(|meta| meta.is_file())
        && [SEARCH_FILE, ROWS_FILE, VECTORS_FILE]
            .iter()
            .any(|file| dir.join(file).is_file())
}

pub(crate) fn key_folders(root: &Path) -> Vec<PathBuf> {
    fs::read_dir(root).map_or_default(|entries| {
        entries
            .flatten()
            .map(|entry| entry.path())
            .filter(|path| holds_index(path))
            .collect()
    })
}

/// The index folders directly under `root`; anything else there is left alone.
pub(crate) fn index_folders(root: &Path) -> Vec<PathBuf> {
    fs::read_dir(root).map_or_default(|entries| {
        entries
            .flatten()
            .map(|entry| entry.path())
            .filter(|path| is_index_folder(path))
            .collect()
    })
}

pub(crate) fn create_private_file(path: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    options.read(true).write(true).create(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.open(path)
}

/// Held for every write, so one build runs at a time across processes. Released on drop.
pub(crate) struct WriterLock {
    _file: File,
}

/// A delete removes the lock file while holding the lock; a writer that was waiting then holds a
/// lock on a file no longer at that name, so it locks again on the file that is.
const LOCK_ATTEMPTS: usize = 8;

/// Waits for the lock. `NotFound` means the folder was deleted meanwhile; the caller recreates it.
pub(crate) fn lock_writer(dir: &Path) -> io::Result<WriterLock> {
    let path = dir.join(LOCK_FILE);
    for _ in 0..LOCK_ATTEMPTS {
        let file = create_private_file(&path)?;
        file.lock()?;
        if names_locked_file(&file, &path) {
            return Ok(WriterLock { _file: file });
        }
    }
    Err(io::Error::other("vault index lock file kept changing"))
}

/// The lock if no one holds it now; `None` while a build or delete runs, or before the first build
/// has made the lock file, which this never creates.
pub(crate) fn try_lock_writer(dir: &Path) -> io::Result<Option<WriterLock>> {
    let path = dir.join(LOCK_FILE);
    let file = match OpenOptions::new().read(true).write(true).open(&path) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error),
    };
    match file.try_lock() {
        Ok(()) if names_locked_file(&file, &path) => Ok(Some(WriterLock { _file: file })),
        Ok(()) | Err(fs::TryLockError::WouldBlock) => Ok(None),
        Err(fs::TryLockError::Error(error)) => Err(error),
    }
}

#[cfg(unix)]
fn names_locked_file(file: &File, path: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    match (file.metadata(), fs::metadata(path)) {
        (Ok(locked), Ok(named)) => locked.dev() == named.dev() && locked.ino() == named.ino(),
        _ => false,
    }
}

#[cfg(windows)]
fn names_locked_file(file: &File, path: &Path) -> bool {
    use std::os::windows::fs::MetadataExt;
    match (file.metadata(), fs::metadata(path)) {
        (Ok(locked), Ok(named)) => locked.creation_time() == named.creation_time(),
        _ => false,
    }
}

#[cfg(not(any(unix, windows)))]
fn names_locked_file(_file: &File, path: &Path) -> bool {
    path.is_file()
}

pub(crate) fn configure(conn: &Connection) -> rusqlite::Result<()> {
    conn.busy_timeout(BUSY_TIMEOUT)?;
    let mode: String = conn.query_row("PRAGMA journal_mode=WAL", [], |row| row.get(0))?;
    if !mode.eq_ignore_ascii_case("wal") {
        return Err(rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_CANTOPEN),
            Some(format!(
                "the cache folder cannot hold a WAL index (journal mode {mode})"
            )),
        ));
    }
    conn.execute_batch(&format!(
        "PRAGMA synchronous=NORMAL; PRAGMA journal_size_limit={WAL_SIZE_LIMIT_BYTES}; PRAGMA cache_size=-{WRITER_CACHE_KIB};"
    ))
}

pub(crate) fn open_flags() -> OpenFlags {
    OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX
}

/// A reader for another thread or process. `None` while no index exists, so a search never
/// creates one.
pub(crate) fn open_reader(dir: &Path) -> rusqlite::Result<Option<Connection>> {
    open_store_reader(dir, &SEARCH)
}

/// `None` while the file is missing, empty or of another version; reading never creates it.
pub(crate) fn open_store_reader(dir: &Path, store: &Store) -> rusqlite::Result<Option<Connection>> {
    let path = store_path(dir, store);
    // Counted from before the file is looked at until SQLite has opened its `-wal` and `-shm`.
    let attaching = Attaching::begin(&path);
    if fs::metadata(&path).map_or(true, |meta| meta.len() == 0) {
        return Ok(None);
    }
    let conn = Connection::open_with_flags(&path, open_flags())?;
    #[cfg(feature = "test-hooks")]
    if store.file == VECTORS_FILE {
        crate::pause::reached(crate::pause::Point::ReaderOpened, dir);
    }
    conn.busy_timeout(BUSY_TIMEOUT)?;
    conn.execute_batch("PRAGMA query_only=1;")?;
    let version: i32 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    drop(attaching);
    Ok((version == store.version).then_some(conn))
}

/// Readers of this process between opening a store file and their first read, per file. Writers
/// open, retire and make files under the folder's writer lock; readers take no lock. SQLite opens
/// the `-wal` and `-shm` beside a file by name at a connection's first read
/// (`pagerOpenWalIfPresent`) and never again, and closes a connection whose file was moved
/// without touching those names (`databaseIsUnmoved`). A reader whose file was removed in between
/// and made again at its path would take the new file's log and reset their shared index under
/// the new file's writer: `database disk image is malformed`, `disk I/O error`, or SIGBUS. So a
/// store file goes only once no reader is in between (`retire_unattached`).
static ATTACHING: Mutex<Vec<(PathBuf, usize)>> = Mutex::new(Vec::new());
/// Signalled each time a reader's first read is done.
static ATTACHED: Condvar = Condvar::new();

fn attaching_readers() -> MutexGuard<'static, Vec<(PathBuf, usize)>> {
    ATTACHING
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// One reader of a file between its open and its first read, counted until it is dropped.
struct Attaching(PathBuf);

impl Attaching {
    fn begin(path: &Path) -> Self {
        let mut readers = attaching_readers();
        match readers.iter_mut().find(|(file, _)| file == path) {
            Some((_, count)) => *count += 1,
            None => readers.push((path.to_path_buf(), 1)),
        }
        Self(path.to_path_buf())
    }
}

impl Drop for Attaching {
    fn drop(&mut self) {
        let mut readers = attaching_readers();
        if let Some(index) = readers.iter().position(|(file, _)| *file == self.0) {
            let last = readers.get_mut(index).is_some_and(|(_, count)| {
                *count -= 1;
                *count == 0
            });
            if last {
                readers.swap_remove(index);
            }
        }
        ATTACHED.notify_all();
    }
}

/// Removes a store file, or renames it to `to`, with its `-wal` and `-shm`, once no reader of
/// this process is between opening it and its first read (`ATTACHING`); the lock is kept until
/// the names are gone, so none opens in between. The wait is that read's.
fn retire_unattached(path: &Path, to: Option<&Path>) -> io::Result<()> {
    let mut readers = attaching_readers();
    while readers.iter().any(|(file, _)| file == path) {
        #[cfg(feature = "test-hooks")]
        {
            drop(readers);
            if let Some(dir) = path.parent() {
                crate::pause::reached(crate::pause::Point::RemovalWaits, dir);
            }
            readers = attaching_readers();
            if !readers.iter().any(|(file, _)| file == path) {
                break;
            }
        }
        readers = ATTACHED
            .wait(readers)
            .unwrap_or_else(std::sync::PoisonError::into_inner);
    }
    match to {
        Some(to) if path.exists() => fs::rename(path, to)?,
        _ => remove_if_present(path)?,
    }
    remove_side_files(path)
}

/// Opens the writer, creating, discarding or setting aside the file as needed. The caller holds
/// the writer lock, so no other writer can be between commits.
pub(crate) fn open_writer(dir: &Path, vault_path: &str) -> rusqlite::Result<(Connection, Repair)> {
    open_store_writer(dir, &SEARCH, vault_path)
}

/// `open_writer` for any of the index's files.
pub(crate) fn open_store_writer(
    dir: &Path,
    store: &Store,
    vault_path: &str,
) -> rusqlite::Result<(Connection, Repair)> {
    let mut repair = Repair::default();
    if fs::metadata(store_path(dir, store)).is_ok_and(|meta| meta.len() == 0) {
        repair.set_aside_damaged = true;
        if let Some(conn) = retire_for_open(dir, store, true)? {
            return Ok((conn, repair));
        }
    }
    let keep_copy = match open_existing(dir, store) {
        Ok(Existing::Usable(conn)) => return Ok((conn, repair)),
        Ok(Existing::Missing) => None,
        Ok(Existing::OtherVersion) => {
            repair.discarded_version = true;
            Some(false)
        }
        Ok(Existing::Damaged) => Some(true),
        Err(error) if is_damage(&error) => Some(true),
        Err(error) => return Err(error),
    };
    if let Some(keep_copy) = keep_copy {
        repair.set_aside_damaged |= keep_copy;
        if let Some(conn) = retire_for_open(dir, store, keep_copy)? {
            return Ok((conn, repair));
        }
    }
    let conn = create(dir, store, vault_path)?;
    repair.created = true;
    Ok((conn, repair))
}

/// Retires a file `open_store_writer` cannot use; the connection when it was reset in place.
fn retire_for_open(
    dir: &Path,
    store: &Store,
    keep_copy: bool,
) -> rusqlite::Result<Option<Connection>> {
    if !store.reset_in_place {
        let retired = if keep_copy {
            set_aside_file(dir, store.file)
        } else {
            discard_file(dir, store.file)
        };
        retired.map_err(io_failure)?;
        return Ok(None);
    }
    match retire_file(dir, store, keep_copy).map_err(io_failure)? {
        Retired::Removed => Ok(None),
        Retired::ResetInPlace => match open_existing(dir, store)? {
            Existing::Usable(conn) => Ok(Some(conn)),
            _ => Err(io_failure(io::Error::other(
                "a file reset in place did not reopen",
            ))),
        },
    }
}

enum Existing {
    Usable(Connection),
    Missing,
    OtherVersion,
    Damaged,
}

fn open_existing(dir: &Path, store: &Store) -> rusqlite::Result<Existing> {
    let path = store_path(dir, store);
    if !path.exists() {
        return Ok(Existing::Missing);
    }
    let conn = Connection::open_with_flags(&path, open_flags())?;
    match conn.query_row("PRAGMA user_version", [], |row| row.get::<_, i32>(0))? {
        0 => return Ok(Existing::Missing),
        version if version == store.version => {}
        _ => return Ok(Existing::OtherVersion),
    }
    configure(&conn)?;
    let interrupted = read_meta(&conn, META_WRITING)?.is_some();
    if interrupted && !quick_check_passes(&conn)? {
        return Ok(Existing::Damaged);
    }
    Ok(Existing::Usable(conn))
}

fn create(dir: &Path, store: &Store, vault_path: &str) -> rusqlite::Result<Connection> {
    let path = store_path(dir, store);
    discard_file(dir, store.file).map_err(io_failure)?;
    create_private_file(&path).map_err(io_failure)?;
    let mut conn = Connection::open_with_flags(&path, open_flags())?;
    if let Some(bytes) = store.page_bytes {
        conn.pragma_update(None, "page_size", bytes)?;
    }
    configure(&conn)?;
    let tx = conn.transaction()?;
    tx.execute_batch(store.schema)?;
    tx.pragma_update(None, "user_version", store.version)?;
    write_meta(&tx, META_VAULT_PATH, vault_path)?;
    tx.commit()?;
    Ok(conn)
}

pub(crate) fn quick_check_passes(conn: &Connection) -> rusqlite::Result<bool> {
    match conn.query_row("PRAGMA quick_check", [], |row| row.get::<_, String>(0)) {
        Ok(verdict) => Ok(verdict == "ok"),
        Err(error) if is_damage(&error) => Ok(false),
        Err(error) => Err(error),
    }
}

pub(crate) fn read_meta(conn: &Connection, key: &str) -> rusqlite::Result<Option<String>> {
    conn.query_row("SELECT value FROM meta WHERE key = ?1", [key], |row| {
        row.get(0)
    })
    .optional()
}

pub(crate) fn write_meta(conn: &Connection, key: &str, value: &str) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO meta(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        [key, value],
    )?;
    Ok(())
}

pub(crate) fn clear_meta(conn: &Connection, key: &str) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM meta WHERE key = ?1", [key])?;
    Ok(())
}

#[expect(
    clippy::needless_pass_by_value,
    reason = "passed to `map` or `map_err` as a function, which hands over its argument"
)]
fn io_failure(error: io::Error) -> rusqlite::Error {
    rusqlite::Error::SqliteFailure(
        rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_IOERR),
        Some(error.to_string()),
    )
}

/// Keeps one damaged copy beside the index for a person to inspect, never more.
pub(crate) fn set_aside(dir: &Path) -> io::Result<()> {
    set_aside_file(dir, SEARCH_FILE)
}

pub(crate) fn set_aside_file(dir: &Path, file: &str) -> io::Result<()> {
    let path = dir.join(file);
    let damaged = with_suffix(&path, DAMAGED_SUFFIX);
    remove_if_present(&damaged)?;
    retire_unattached(&path, Some(&damaged))
}

/// Removes one index file and its WAL files; the next open starts from nothing.
pub(crate) fn discard_file(dir: &Path, file: &str) -> io::Result<()> {
    retire_unattached(&dir.join(file), None)
}

fn remove_side_files(path: &Path) -> io::Result<()> {
    for suffix in SQLITE_SIDE_SUFFIXES {
        remove_if_present(&with_suffix(path, suffix))?;
    }
    Ok(())
}

fn remove_if_present(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

/// Bytes of every file under `dir`: the index, its WAL files and any damaged copy.
pub(crate) fn folder_bytes(dir: &Path) -> u64 {
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    entries
        .flatten()
        .map(|entry| match entry.file_type() {
            Ok(kind) if kind.is_dir() => folder_bytes(&entry.path()),
            Ok(_) => entry.metadata().map_or(0, |meta| meta.len()),
            Err(_) => 0,
        })
        .sum()
}

/// How often this process deleted each index folder, and every folder at once (the empty path).
/// A row batch carries the count its lookup saw and writes nothing once it moved, so a Delete or
/// switch-off is not undone by a batch in flight, even one for a vault that had no index yet. The
/// count is per process, and the app is one process; another process's writes are told apart by
/// what the files hold (`vectors`: the file's `store_id`).
static DELETIONS: std::sync::Mutex<Vec<(PathBuf, i64)>> = std::sync::Mutex::new(Vec::new());

pub(crate) fn deletions(dir: &Path) -> i64 {
    let deleted = DELETIONS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    deleted
        .iter()
        .filter(|(folder, _)| folder == dir || folder.as_os_str().is_empty())
        .map(|(_, count)| *count)
        .sum()
}

pub(crate) fn count_deletion(dir: Option<&Path>) {
    let dir = dir.unwrap_or_else(|| Path::new(""));
    let mut deleted = DELETIONS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    match deleted.iter_mut().find(|(folder, _)| folder == dir) {
        Some((_, count)) => *count += 1,
        None => deleted.push((dir.to_path_buf(), 1)),
    }
}

/// Deletes an index folder (`is_index_folder`) file by file while holding its writer lock, so no
/// build is between commits. Where another process still holds the index open (Windows refuses to
/// delete it), the tables are emptied in place and the folder stays. The lock file goes while the
/// lock is held, so a writer waiting on it locks afresh (`lock_writer`).
pub(crate) fn delete_locked(dir: &Path, lock: WriterLock) -> io::Result<()> {
    count_deletion(Some(dir));
    let search = search_path(dir);
    let rows = dir.join(ROWS_FILE);
    let vectors = dir.join(VECTORS_FILE);
    let search_removed = retire_unattached(&search, None);
    let rows_removed = retire_unattached(&rows, None);
    let vectors_removed = retire_unattached(&vectors, None);
    if search_removed.is_err() || rows_removed.is_err() || vectors_removed.is_err() {
        if let Err(error) = search_removed {
            empty_in_place(dir).map_err(|_| error)?;
        }
        if let Err(error) = rows_removed {
            empty_rows_in_place(&rows).map_err(|_| error)?;
        }
        if let Err(error) = vectors_removed {
            count_deletion(Some(&vectors));
            reset_in_place(&vectors, &crate::vectors::VECTORS).map_err(|_| error)?;
        }
        remove_if_present(&with_suffix(&vectors, DAMAGED_SUFFIX))?;
        return Ok(());
    }
    for name in INDEX_FILE_NAMES.iter().chain(OS_LITTER.iter()) {
        if *name != LOCK_FILE {
            remove_if_present(&dir.join(name))?;
        }
    }
    // Unix unlinks a locked file, so the name goes first and a waiter sees it changed. Windows
    // refuses to delete a file it has open, so the name goes once the lock is released.
    #[cfg(unix)]
    let _ = remove_if_present(&dir.join(LOCK_FILE));
    drop(lock);
    #[cfg(not(unix))]
    let _ = remove_if_present(&dir.join(LOCK_FILE));
    let _ = fs::remove_dir(dir);
    Ok(())
}

fn empty_in_place(dir: &Path) -> rusqlite::Result<()> {
    let conn = Connection::open_with_flags(search_path(dir), open_flags())?;
    conn.busy_timeout(BUSY_TIMEOUT)?;
    conn.execute_batch(
        "BEGIN IMMEDIATE; DELETE FROM files; INSERT INTO terms(terms) VALUES ('delete-all'); COMMIT; VACUUM;",
    )
}

fn empty_rows_in_place(path: &Path) -> rusqlite::Result<()> {
    let conn = Connection::open_with_flags(path, open_flags())?;
    conn.busy_timeout(BUSY_TIMEOUT)?;
    conn.execute_batch("BEGIN IMMEDIATE; DELETE FROM rows; COMMIT; VACUUM;")
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Retired {
    Removed,
    ResetInPlace,
}

/// Retires a store's file under the folder's writer lock and counts it as a deletion: removed, or
/// renamed aside when `keep_copy` (one damaged copy, never more), with its WAL files; an older
/// damaged copy goes either way. Where another handle keeps the platform from removing it
/// (Windows), it is reset in place: it then holds nothing and names no model, as a new file.
pub(crate) fn retire_file(dir: &Path, store: &Store, keep_copy: bool) -> io::Result<Retired> {
    let path = store_path(dir, store);
    let copy = with_suffix(&path, DAMAGED_SUFFIX);
    if path.exists() {
        count_deletion(Some(&path));
    }
    remove_if_present(&copy)?;
    match retire_unattached(&path, keep_copy.then_some(copy.as_path())) {
        Ok(()) => Ok(Retired::Removed),
        Err(error) => {
            reset_in_place(&path, store).map_err(|_| error)?;
            Ok(Retired::ResetInPlace)
        }
    }
}

/// Makes a file another handle keeps into a new, empty store. The schema's rows are deleted
/// without reading any table, so a damaged page cannot stop it, and `user_version` goes in the
/// same transaction, so a reader in between finds no store. VACUUM then copies nothing, and a
/// checkpoint truncates the WAL, so no vector stays in freed pages or the log.
fn reset_in_place(path: &Path, store: &Store) -> rusqlite::Result<()> {
    let conn = Connection::open_with_flags(path, open_flags())?;
    conn.busy_timeout(BUSY_TIMEOUT)?;
    let vault_path = read_meta(&conn, META_VAULT_PATH).ok().flatten();
    conn.execute_batch(
        "PRAGMA writable_schema=ON; BEGIN IMMEDIATE; DELETE FROM sqlite_schema;
         PRAGMA user_version=0; COMMIT; PRAGMA writable_schema=OFF;",
    )?;
    drop(conn);
    let mut conn = Connection::open_with_flags(path, open_flags())?;
    configure(&conn)?;
    conn.execute_batch("VACUUM;")?;
    let tx = conn.transaction()?;
    tx.execute_batch(store.schema)?;
    tx.pragma_update(None, "user_version", store.version)?;
    if let Some(vault_path) = vault_path {
        write_meta(&tx, META_VAULT_PATH, &vault_path)?;
    }
    tx.commit()?;
    conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))
}

/// Retires `vectors.sqlite` (`retire_file`) while the folder's writer lock is held, and the folder
/// too once no store is left in it.
pub(crate) fn delete_vectors_locked(dir: &Path, lock: WriterLock) -> io::Result<()> {
    if retire_file(dir, &crate::vectors::VECTORS, false)? == Retired::Removed
        && !holds_index(dir)
        && is_index_folder(dir)
    {
        return delete_locked(dir, lock);
    }
    Ok(())
}

/// The index holds each document's words, so it should not outlive its use: a folder opened at
/// least every two weeks keeps its index, and one left longer pays one rebuild (seconds, even at
/// 50,000 files) when it is opened again.
pub(crate) const UNUSED_AFTER: Duration = Duration::from_hours(336);

/// How long another build's indexes stay unopened before this build removes them (Q53): long
/// enough for a month on a beta, short enough that an index is not kept twice for long.
pub(crate) const OTHER_BUILD_UNOPENED_AFTER: Duration = Duration::from_hours(720);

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

/// Removes each other format's folder whose stamp says no build opened it for
/// `OTHER_BUILD_UNOPENED_AFTER`, when it holds only its stamp and marked key folders. Its files
/// are another build's, so none is opened: their age is the stamp's.
fn sweep_other_formats(top: &Path, own: &Path, now: SystemTime) -> usize {
    let Ok(entries) = fs::read_dir(top) else {
        return 0;
    };
    let mut removed = 0;
    for folder in entries.flatten().map(|entry| entry.path()) {
        let numbered = folder
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| !name.is_empty() && name.bytes().all(|byte| byte.is_ascii_digit()));
        if !numbered || folder == own || !unopened_since(&folder, now) {
            continue;
        }
        let Some(vaults) = only_marked_vaults(&folder) else {
            continue;
        };
        let emptied = vaults.iter().all(|vault| fs::remove_dir_all(vault).is_ok());
        for litter in OS_LITTER {
            let _ = remove_if_present(&folder.join(litter));
        }
        if emptied
            && fs::remove_file(folder.join(OPENED_STAMP)).is_ok()
            && fs::remove_dir(&folder).is_ok()
        {
            removed += vaults.len();
        }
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

/// The key folders of a format folder, when everything else in it is its stamp or OS litter.
fn only_marked_vaults(format_folder: &Path) -> Option<Vec<PathBuf>> {
    let mut vaults = Vec::new();
    for entry in fs::read_dir(format_folder).ok()?.flatten() {
        let path = entry.path();
        let name = entry.file_name();
        let name = name.to_str()?;
        if name == OPENED_STAMP || OS_LITTER.contains(&name) {
            continue;
        }
        let marked = named_by_key(&path)
            && fs::symlink_metadata(path.join(MARKER_FILE)).is_ok_and(|meta| meta.is_file());
        if !marked {
            return None;
        }
        vaults.push(path);
    }
    Some(vaults)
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
