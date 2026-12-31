//! A rebuildable full-text index of a vault's Markdown files, kept per vault in the OS cache directory.
//! The files are the only truth: every row carries the stamp of its file, and deleting the index changes no answer.

mod confine;
mod formats;
mod kept_history;
mod lifecycle;
mod location;
mod passage;
#[cfg(feature = "test-hooks")]
#[doc(hidden)]
pub mod pause;
pub mod rows;
mod search;
mod segment;
mod stamps;
pub mod vectors;

use lifecycle::{
    META_LAST_USED_MS, META_WRITING, clear_meta, create_index_dir, is_damage, lock_writer,
    open_reader, open_writer, quick_check_passes, set_aside, write_meta,
};
use rusqlite::{Connection, params};
use sha2::{Digest, Sha256};
use stamps::{Sha, is_racy, now_ns, sha256};
use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::{Receiver, sync_channel};
use std::time::{Duration, Instant, SystemTime};

pub use confined_files::VAULT_NOTE_MAX_BYTES;
pub use kept_history::{read_kept_history, write_kept_history};
pub use lifecycle::{Repair, named_by_key};
pub use location::{
    INDEX_DIR_OVERRIDE_ENV, canonical_vault_root, index_dir, index_dir_override_honoured,
    indexes_root, vault_key,
};
pub use search::{Found, Hit};
pub use stamps::{Stamp, Volume};

#[derive(Debug)]
pub enum Error {
    Io(std::io::Error),
    Sql(rusqlite::Error),
    /// `Progress::request_cancel` stopped the build; what was committed stays consistent.
    Cancelled,
    /// Search by meaning's store was deleted, retired or replaced while a `vectors::plan` ran;
    /// nothing more was written.
    Deleted,
    /// [`sync_changed`] found an index just created or set aside: only a full listing can fill
    /// it, so the caller walks the folder and calls [`sync_listed`].
    NeedsFullPass,
}

impl Error {
    /// The file is damaged; `set_aside_damaged` and a new `sync` rebuild it.
    pub fn is_damage(&self) -> bool {
        matches!(self, Self::Sql(error) if is_damage(error))
    }
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Io(error) => write!(f, "vault index: {error}"),
            Self::Sql(error) => write!(f, "vault index: {error}"),
            Self::Cancelled => f.write_str("vault index: build cancelled"),
            Self::Deleted => {
                f.write_str("vault index: search by meaning was deleted while it was prepared")
            }
            Self::NeedsFullPass => f.write_str("vault index: a new index needs a full pass"),
        }
    }
}

impl std::error::Error for Error {}

impl From<std::io::Error> for Error {
    fn from(error: std::io::Error) -> Self {
        Self::Io(error)
    }
}

impl From<rusqlite::Error> for Error {
    fn from(error: rusqlite::Error) -> Self {
        Self::Sql(error)
    }
}

pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, Default)]
pub struct Progress {
    indexed: AtomicU64,
    total: AtomicU64,
    building: AtomicBool,
    cancel: AtomicBool,
}

impl Progress {
    /// Files whose rows match the disk so far, including those that needed no work.
    pub fn indexed(&self) -> u64 {
        self.indexed.load(Ordering::Relaxed)
    }
    pub fn total(&self) -> u64 {
        self.total.load(Ordering::Relaxed)
    }
    pub fn is_building(&self) -> bool {
        self.building.load(Ordering::Relaxed)
    }
    pub fn request_cancel(&self) {
        self.cancel.store(true, Ordering::Relaxed);
    }
    fn cancelled(&self) -> bool {
        self.cancel.load(Ordering::Relaxed)
    }
}

/// Runs the integrity check on every open, not only after an interrupted write.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Check {
    IfInterrupted,
    Always,
}

#[derive(Clone, Debug, Default)]
pub struct SyncReport {
    pub files: usize,
    pub unchanged: usize,
    pub indexed: usize,
    pub verified: usize,
    pub removed: usize,
    pub repair: Repair,
    pub stamp_pass: Duration,
    pub write: Duration,
    /// The `stat` calls the stamp pass made: one per file the caller handed no stamp for, and one
    /// per folder above those files. A walk's stamps cost none.
    pub stats: usize,
    /// Notes larger than [`VAULT_NOTE_MAX_BYTES`], left unread and out of the index, so a search
    /// never finds them; each is an issue for the caller to show.
    pub oversized: Vec<String>,
}

/// One file the caller's folder walk listed: its path relative to the root, `/`-separated, and
/// the stamp the walk read for it, so the index does not stat it again. `None` when the walk read
/// none it could vouch for (Windows lists no change time), and the index stats it itself.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ListedFile {
    pub path: String,
    pub stamp: Option<Stamp>,
}

/// A file as a stamp pass takes it: a path, and the stamp a walk read for it if any.
trait Listed {
    fn path(&self) -> &str;
    fn stamp(&self) -> Option<Stamp>;
}

impl Listed for ListedFile {
    fn path(&self) -> &str {
        &self.path
    }
    fn stamp(&self) -> Option<Stamp> {
        self.stamp
    }
}

impl Listed for String {
    fn path(&self) -> &str {
        self
    }
    fn stamp(&self) -> Option<Stamp> {
        None
    }
}

/// What a pass brings in line: every file of the folder, or only paths a watcher saw change.
#[derive(Clone, Copy)]
enum Scope<'a> {
    Paths(&'a [String]),
    Listed(&'a [ListedFile]),
    Changed(&'a [String]),
}

/// Brings the vault's index in line with `files` (paths relative to `root`, `/`-separated, as the
/// caller's folder walk found them), stamping each file itself. Missing, older, newer or damaged
/// index files are discarded and rebuilt here; searches on other connections see each committed
/// batch.
pub fn sync(
    root: &Path,
    files: &[String],
    progress: &Progress,
    check: Check,
) -> Result<SyncReport> {
    sync_scope(root, Scope::Paths(files), progress, check)
}

/// [`sync`] with the stamps the caller's walk already read, so a pass costs one `stat` per file.
pub fn sync_listed(
    root: &Path,
    files: &[ListedFile],
    progress: &Progress,
    check: Check,
) -> Result<SyncReport> {
    sync_scope(root, Scope::Listed(files), progress, check)
}

/// Brings in line only `changed` (relative paths a watcher reported, which the caller's walk rule
/// admits): each is stamped and re-indexed, or its row removed when the file is gone. Every other
/// row stays as it is. An index just created or set aside is [`Error::NeedsFullPass`].
pub fn sync_changed(
    root: &Path,
    changed: &[String],
    progress: &Progress,
    check: Check,
) -> Result<SyncReport> {
    sync_scope(root, Scope::Changed(changed), progress, check)
}

fn sync_scope(root: &Path, scope: Scope, progress: &Progress, check: Check) -> Result<SyncReport> {
    let root = &canonical_vault_root(root)?;
    let dir = index_dir(root)?;
    let _lock = lock_index_dir(&dir)?;
    progress.cancel.store(false, Ordering::Relaxed);
    progress.building.store(true, Ordering::Relaxed);
    let outcome = match sync_locked(&dir, root, scope, progress, check) {
        Err(error) if error.is_damage() => {
            set_aside(&dir)?;
            sync_locked(&dir, root, scope, progress, check).map(|mut report| {
                report.repair.set_aside_damaged = true;
                report
            })
        }
        outcome => outcome,
    };
    progress.building.store(false, Ordering::Relaxed);
    outcome
}

fn sync_locked(
    dir: &Path,
    root: &Path,
    scope: Scope,
    progress: &Progress,
    check: Check,
) -> Result<SyncReport> {
    let vault_path = root.to_string_lossy();
    let (mut conn, mut repair) = open_writer(dir, &vault_path)?;
    if check == Check::Always && !repair.created && !quick_check_passes(&conn)? {
        drop(conn);
        set_aside(dir)?;
        let (reopened, _) = open_writer(dir, &vault_path)?;
        conn = reopened;
        repair.set_aside_damaged = true;
        repair.created = true;
    }
    write_meta(&conn, META_LAST_USED_MS, &now_ms().to_string())?;

    if repair.created && matches!(scope, Scope::Changed(_)) {
        return Err(Error::NeedsFullPass);
    }

    let started = Instant::now();
    let plan = match scope {
        Scope::Paths(files) => stamp_pass(&conn, root, files)?,
        Scope::Listed(files) => stamp_pass(&conn, root, files)?,
        Scope::Changed(paths) => changed_pass(&conn, root, paths)?,
    };
    let stamp_pass_time = started.elapsed();
    let mut report = SyncReport {
        files: plan.listed,
        unchanged: plan.unchanged,
        removed: plan.removed.len(),
        repair,
        stamp_pass: stamp_pass_time,
        stats: plan.stats,
        oversized: plan
            .oversized
            .iter()
            .map(|path| (*path).to_string())
            .collect(),
        ..SyncReport::default()
    };
    progress.total.store(plan.listed as u64, Ordering::Relaxed);
    progress
        .indexed
        .store(plan.unchanged as u64, Ordering::Relaxed);
    if plan.work.is_empty() && plan.removed.is_empty() {
        return Ok(report);
    }

    let written = Instant::now();
    write_meta(&conn, META_WRITING, &std::process::id().to_string())?;
    remove_rows(&mut conn, &plan.removed)?;
    let counts = index_work(&mut conn, root, &plan.work, progress);
    let stopped = match counts {
        Ok(counts) => {
            report.indexed = counts.indexed;
            report.verified = counts.verified;
            report.removed += counts.removed;
            None
        }
        Err(Error::Cancelled) => Some(Error::Cancelled),
        Err(error) => return Err(error),
    };
    let settle = stopped.is_none() && report.indexed >= SETTLE_AFTER_FILES;
    if settle {
        settle_merges(&conn)?;
    }
    clear_meta(&conn, META_WRITING)?;
    if settle {
        // The merges leave the WAL near its checkpoint size; emptying it now keeps the next
        // one-file commit from paying for that checkpoint.
        conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))?;
    }
    report.write = written.elapsed();
    match stopped {
        Some(error) => Err(error),
        None => Ok(report),
    }
}

/// A large build leaves FTS5 merge work pending, which the next small writes would each pay for
/// (one edited file took up to 175 ms after a 10,000-file build). Finishing it here keeps a
/// one-file update to a few milliseconds.
const SETTLE_AFTER_FILES: usize = 1000;
const MERGE_PAGES_PER_STEP: i64 = 500;

fn settle_merges(conn: &Connection) -> rusqlite::Result<()> {
    loop {
        let before = conn.total_changes();
        conn.execute(
            "INSERT INTO terms(terms, rank) VALUES ('merge', ?1)",
            [MERGE_PAGES_PER_STEP],
        )?;
        if conn.total_changes() - before < 2 {
            return Ok(());
        }
    }
}

/// Milliseconds since 1970, 0 on a clock set before it.
fn now_ms() -> i64 {
    confined_files::epoch_milliseconds(SystemTime::now()).max(0)
}

struct Row {
    id: i64,
    stamp: Stamp,
    read_at_ns: i64,
    sha: Vec<u8>,
}

struct Work<'a> {
    path: &'a str,
    row_id: Option<i64>,
    /// Same stamp, but modified too close to the row's read: compared by hash before re-indexing.
    racy_sha: Option<Vec<u8>>,
}

/// A row whose file is gone, unlisted or past the size cap, and the path it was read under: a
/// writer that held no lock during the pass looks the row up again by that path.
struct Removed {
    id: i64,
    path: String,
}

impl Removed {
    fn of(row: &Row, path: &str) -> Self {
        Self {
            id: row.id,
            path: path.to_string(),
        }
    }
}

#[derive(Default)]
struct Plan<'a> {
    listed: usize,
    unchanged: usize,
    work: Vec<Work<'a>>,
    removed: Vec<Removed>,
    stats: usize,
    oversized: Vec<&'a str>,
}

impl<'a> Plan<'a> {
    /// Plans one file that is there: unchanged, compared by hash, re-indexed or indexed anew. A
    /// note past the size cap is not read; its row, if any, goes.
    fn file(&mut self, path: &'a str, stamp: Stamp, row: Option<Row>) {
        if u64::try_from(stamp.size).unwrap_or(u64::MAX) > VAULT_NOTE_MAX_BYTES {
            self.oversized.push(path);
            self.removed.extend(row.map(|row| Removed::of(&row, path)));
            return;
        }
        self.listed += 1;
        match row {
            Some(row)
                if stamp.is_vouched()
                    && row.stamp == stamp
                    && !is_racy(stamp.mtime_ns, row.read_at_ns) =>
            {
                self.unchanged += 1;
            }
            Some(row) if row.stamp == stamp => self.work.push(Work {
                path,
                row_id: Some(row.id),
                racy_sha: Some(row.sha),
            }),
            Some(row) => self.work.push(Work {
                path,
                row_id: Some(row.id),
                racy_sha: None,
            }),
            None => self.work.push(Work {
                path,
                row_id: None,
                racy_sha: None,
            }),
        }
    }
}

/// Compares every listed file with its row, stamping in parallel only the files the caller handed
/// no stamp for. O(n) lookups. A file whose stamp its volume does not vouch for (`Volume`) is still
/// read and compared by hash when the stamp matches, so the index never keeps an older version's
/// words.
fn stamp_pass<'a, F: Listed>(conn: &Connection, root: &Path, files: &'a [F]) -> Result<Plan<'a>> {
    let mut rows = load_rows(conn)?;
    let unstamped: Vec<&str> = files
        .iter()
        .filter(|file| file.stamp().is_none())
        .map(Listed::path)
        .collect();
    let (stamped, stats) = stat_counted(root, &unstamped);
    let mut stamped = stamped.into_iter();
    let mut plan = Plan {
        stats,
        ..Plan::default()
    };
    let mut seen = HashSet::with_capacity(files.len());
    for file in files {
        let stamp = match file.stamp() {
            Some(stamp) => Some(stamp),
            None => stamped.next().flatten(),
        };
        let path = file.path();
        if !confine::admits_name(path) || !seen.insert(path) {
            continue;
        }
        let row = rows.remove(path);
        match stamp {
            Some(stamp) => plan.file(path, stamp, row),
            None => plan.removed.extend(row.map(|row| Removed::of(&row, path))),
        }
    }
    plan.removed.extend(
        rows.into_iter()
            .map(|(path, row)| Removed { id: row.id, path }),
    );
    Ok(plan)
}

/// [`stamp_pass`] over the paths a watcher reported: each is stamped and looked up by its path,
/// and no other row is read. `listed` counts every row the index keeps once the pass is written.
fn changed_pass<'a>(conn: &Connection, root: &Path, paths: &'a [String]) -> Result<Plan<'a>> {
    let rows_before: i64 = conn.query_row("SELECT count(*) FROM files", [], |row| row.get(0))?;
    let admitted: Vec<&str> = {
        let mut seen = HashSet::with_capacity(paths.len());
        paths
            .iter()
            .map(String::as_str)
            .filter(|path| confine::admits_name(path) && seen.insert(*path))
            .collect()
    };
    let (stamps, stats) = stat_counted(root, &admitted);
    let mut plan = Plan {
        stats,
        ..Plan::default()
    };
    let mut statement = conn.prepare_cached(
        "SELECT id, mtime_ns, size, ctime_ns, read_at_ns, sha256 FROM files WHERE path = ?1",
    )?;
    let mut created = 0_usize;
    for (path, stamp) in admitted.into_iter().zip(stamps) {
        let row = statement
            .query_row([path], |row| {
                Ok(Row {
                    id: row.get(0)?,
                    stamp: Stamp {
                        mtime_ns: row.get(1)?,
                        size: row.get(2)?,
                        ctime_ns: row.get(3)?,
                    },
                    read_at_ns: row.get(4)?,
                    sha: row.get(5)?,
                })
            })
            .map(Some)
            .or_else(|error| match error {
                rusqlite::Error::QueryReturnedNoRows => Ok(None),
                error => Err(error),
            })?;
        match stamp {
            Some(stamp) => {
                // A new note past the size cap is not listed and gets no row, so it adds none.
                let is_new = row.is_none();
                let listed_before = plan.listed;
                plan.file(path, stamp, row);
                created += usize::from(is_new && plan.listed > listed_before);
            }
            None => plan.removed.extend(row.map(|row| Removed::of(&row, path))),
        }
    }
    let listed_here = plan.listed;
    let kept_elsewhere = usize::try_from(rows_before)
        .unwrap_or(0)
        .saturating_sub(plan.removed.len())
        .saturating_sub(listed_here - created);
    plan.listed = kept_elsewhere + listed_here;
    plan.unchanged += kept_elsewhere;
    Ok(plan)
}

fn load_rows(conn: &Connection) -> Result<HashMap<String, Row>> {
    let mut statement =
        conn.prepare("SELECT path, id, mtime_ns, size, ctime_ns, read_at_ns, sha256 FROM files")?;
    let rows = statement
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                Row {
                    id: row.get(1)?,
                    stamp: Stamp {
                        mtime_ns: row.get(2)?,
                        size: row.get(3)?,
                        ctime_ns: row.get(4)?,
                    },
                    read_at_ns: row.get(5)?,
                    sha: row.get(6)?,
                },
            ))
        })?
        .collect::<rusqlite::Result<HashMap<_, _>>>()?;
    Ok(rows)
}

/// Threads that stat, read and hash files. The opens of one volume are serialized by the file
/// system, so past three threads the wait is spent spinning as system CPU and nothing answers
/// sooner (the measurement is in `vault-document`'s `reader_threads`); the shared background count
/// leaves two cores to the interface.
const MAX_FILE_THREADS: usize = 3;

fn worker_count() -> usize {
    confined_files::background_worker_count().min(MAX_FILE_THREADS)
}

/// `None` for a file that is gone or that `confine` does not admit. A few files are stamped on the
/// calling thread.
fn stat_all(root: &Path, files: &[String]) -> Vec<Option<Stamp>> {
    let paths: Vec<&str> = files.iter().map(String::as_str).collect();
    stat_counted(root, &paths).0
}

/// [`stat_all`], with how many `stat` calls the stamps took.
fn stat_counted(root: &Path, files: &[&str]) -> (Vec<Option<Stamp>>, usize) {
    if files.is_empty() {
        return (Vec::new(), 0);
    }
    let volume = &Volume::of(root);
    let threads = if files.len() <= INLINE_WORK_FILES {
        1
    } else {
        worker_count()
    };
    let chunk = files.len().div_ceil(threads).max(1);
    let stamp_chunk = |paths: &[&str]| {
        let mut folders = confine::Folders::new(root);
        let stamps = paths
            .iter()
            .map(|path| folders.stamp(path, volume))
            .collect::<Vec<_>>();
        (stamps, folders.stats())
    };
    if threads == 1 {
        return stamp_chunk(files);
    }
    std::thread::scope(|scope| {
        let handles: Vec<_> = files
            .chunks(chunk)
            .map(|paths| (paths.len(), scope.spawn(move || stamp_chunk(paths))))
            .collect();
        let mut stats = 0;
        let mut stamps = Vec::with_capacity(files.len());
        for (count, handle) in handles {
            let (part, part_stats) = handle.join().unwrap_or_else(|_| (vec![None; count], 0));
            stamps.extend(part);
            stats += part_stats;
        }
        (stamps, stats)
    })
}

fn remove_rows(conn: &mut Connection, removed: &[Removed]) -> Result<()> {
    if removed.is_empty() {
        return Ok(());
    }
    let tx = conn.transaction()?;
    {
        let mut terms = tx.prepare_cached("DELETE FROM terms WHERE rowid = ?1")?;
        let mut files = tx.prepare_cached("DELETE FROM files WHERE id = ?1")?;
        for Removed { id, .. } in removed {
            terms.execute([id])?;
            files.execute([id])?;
        }
    }
    tx.commit()?;
    Ok(())
}

/// Only the first part of a pathological file is searchable; its hash still covers all of it.
const TEXT_CAP_BYTES: usize = 8 * 1024 * 1024;
/// Prepared files waiting for the writer; bounds memory to a few dozen documents.
const PIPELINE_DEPTH: usize = 64;
const BATCH_FILES: u64 = 1000;
/// An edit or two is read on the calling thread; starting workers would cost more than the work.
const INLINE_WORK_FILES: usize = 16;
/// Each commit makes progress visible to searches and to the status line.
const BATCH_TIME: Duration = Duration::from_millis(250);

enum Prepared {
    Text {
        slot: usize,
        stamp: Stamp,
        sha: Sha,
        read_at_ns: i64,
        body: String,
        name: String,
    },
    Unchanged {
        slot: usize,
        read_at_ns: i64,
    },
    Gone {
        slot: usize,
    },
}

#[derive(Default)]
struct Counts {
    indexed: usize,
    verified: usize,
    removed: usize,
}

/// Workers read, hash and segment files while this thread writes them in batches, so memory holds
/// at most `PIPELINE_DEPTH` documents however large the vault.
fn index_work(
    conn: &mut Connection,
    root: &Path,
    work: &[Work],
    progress: &Progress,
) -> Result<Counts> {
    let volume = &Volume::of(root);
    if work.len() <= INLINE_WORK_FILES {
        let (sender, receiver) = sync_channel::<Prepared>(work.len());
        for (slot, item) in work.iter().enumerate() {
            sender
                .send(prepare(root, volume, item, slot))
                .map_err(|_| Error::Cancelled)?;
        }
        drop(sender);
        return write_prepared(conn, receiver, work, progress);
    }
    let next = AtomicUsize::new(0);
    std::thread::scope(|scope| {
        let (sender, receiver) = sync_channel::<Prepared>(PIPELINE_DEPTH);
        for _ in 0..worker_count() {
            let sender = sender.clone();
            let next = &next;
            scope.spawn(move || {
                loop {
                    let slot = next.fetch_add(1, Ordering::Relaxed);
                    let Some(item) = work.get(slot) else { break };
                    if progress.cancelled() {
                        break;
                    }
                    if sender.send(prepare(root, volume, item, slot)).is_err() {
                        break;
                    }
                }
            });
        }
        drop(sender);
        let written = write_prepared(conn, receiver, work, progress);
        if written.is_err() {
            next.store(work.len(), Ordering::Relaxed);
        }
        written
    })
}

fn prepare(root: &Path, volume: &Volume, work: &Work, slot: usize) -> Prepared {
    let read_at_ns = now_ns();
    let Some((mut file, metadata)) = confine::open(root, work.path) else {
        return Prepared::Gone { slot };
    };
    // Grown past the cap since its stamp: the next pass reports it.
    if metadata.len() > VAULT_NOTE_MAX_BYTES {
        return Prepared::Gone { slot };
    }
    let stamp = volume.stamp_open(&file, &metadata);
    let mut text = Vec::with_capacity(
        usize::try_from(metadata.len())
            .unwrap_or(0)
            .min(TEXT_CAP_BYTES),
    );
    let mut hasher = Sha256::new();
    if read_hashing(&mut file, &mut text, &mut hasher).is_err() {
        return Prepared::Gone { slot };
    }
    let sha = sha256(hasher);
    if work.racy_sha.as_deref() == Some(sha.as_slice()) {
        return Prepared::Unchanged { slot, read_at_ns };
    }
    let mut body = String::new();
    segment::segment_into(&String::from_utf8_lossy(&text), &mut body);
    let mut name = String::new();
    segment::segment_into(
        work.path.strip_suffix(".md").unwrap_or(work.path),
        &mut name,
    );
    Prepared::Text {
        slot,
        stamp,
        sha,
        read_at_ns,
        body,
        name,
    }
}

#[expect(
    clippy::large_stack_arrays,
    reason = "a 64 KiB read buffer fits the stack of every thread that runs it"
)]
/// Keeps the first `TEXT_CAP_BYTES` and hashes everything.
fn read_hashing(
    file: &mut std::fs::File,
    text: &mut Vec<u8>,
    hasher: &mut Sha256,
) -> std::io::Result<()> {
    let mut buffer = [0u8; 64 * 1024];
    loop {
        let read = match file.read(&mut buffer) {
            Ok(0) => return Ok(()),
            Ok(read) => read,
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(error),
        };
        let Some(chunk) = buffer.get(..read) else {
            return Err(std::io::Error::other(
                "a read returned more bytes than the buffer holds",
            ));
        };
        hasher.update(chunk);
        let room = TEXT_CAP_BYTES.saturating_sub(text.len()).min(read);
        text.extend_from_slice(chunk.get(..room).unwrap_or(chunk));
    }
}

/// A prepared slot always indexes `work`; a stray one is reported as a corrupt pipeline.
fn work_item<'w, 'a>(work: &'w [Work<'a>], slot: usize) -> Result<&'w Work<'a>> {
    work.get(slot).ok_or_else(|| {
        Error::Io(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "a prepared file has no work item",
        ))
    })
}

fn write_prepared(
    conn: &mut Connection,
    receiver: Receiver<Prepared>,
    work: &[Work],
    progress: &Progress,
) -> Result<Counts> {
    let mut counts = Counts::default();
    let mut incoming = receiver.into_iter().peekable();
    while incoming.peek().is_some() {
        let tx = conn.transaction()?;
        let batch_started = Instant::now();
        let mut in_batch = 0u64;
        {
            let mut delete_terms = tx.prepare_cached("DELETE FROM terms WHERE rowid = ?1")?;
            let mut delete_file = tx.prepare_cached("DELETE FROM files WHERE id = ?1")?;
            let mut update_file = tx.prepare_cached(
                "UPDATE files SET mtime_ns = ?2, size = ?3, ctime_ns = ?4, read_at_ns = ?5, sha256 = ?6 WHERE id = ?1",
            )?;
            let mut insert_file = tx.prepare_cached(
                "INSERT INTO files(path, mtime_ns, size, ctime_ns, read_at_ns, sha256) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            )?;
            let mut insert_terms =
                tx.prepare_cached("INSERT INTO terms(rowid, body, name) VALUES (?1, ?2, ?3)")?;
            let mut touch_file =
                tx.prepare_cached("UPDATE files SET read_at_ns = ?2 WHERE id = ?1")?;
            for prepared in incoming.by_ref() {
                match prepared {
                    Prepared::Text {
                        slot,
                        stamp,
                        sha,
                        read_at_ns,
                        body,
                        name,
                    } => {
                        let item = work_item(work, slot)?;
                        let id = if let Some(id) = item.row_id {
                            delete_terms.execute([id])?;
                            update_file.execute(params![
                                id,
                                stamp.mtime_ns,
                                stamp.size,
                                stamp.ctime_ns,
                                read_at_ns,
                                sha.as_slice()
                            ])?;
                            id
                        } else {
                            insert_file.execute(params![
                                item.path,
                                stamp.mtime_ns,
                                stamp.size,
                                stamp.ctime_ns,
                                read_at_ns,
                                sha.as_slice()
                            ])?;
                            tx.last_insert_rowid()
                        };
                        insert_terms.execute(params![id, body, name])?;
                        counts.indexed += 1;
                    }
                    Prepared::Unchanged { slot, read_at_ns } => {
                        if let Some(id) = work_item(work, slot)?.row_id {
                            touch_file.execute(params![id, read_at_ns])?;
                        }
                        counts.verified += 1;
                    }
                    Prepared::Gone { slot } => {
                        if let Some(id) = work_item(work, slot)?.row_id {
                            delete_terms.execute([id])?;
                            delete_file.execute([id])?;
                            counts.removed += 1;
                        }
                    }
                }
                in_batch += 1;
                if in_batch >= BATCH_FILES || batch_started.elapsed() >= BATCH_TIME {
                    break;
                }
            }
        }
        tx.commit()?;
        progress.indexed.fetch_add(in_batch, Ordering::Relaxed);
    }
    if progress.cancelled() {
        return Err(Error::Cancelled);
    }
    Ok(counts)
}

/// A read connection for searches. `None` while the vault has no usable index; never creates one.
pub struct Searcher {
    conn: Connection,
    root: PathBuf,
}

impl Searcher {
    pub fn open(root: &Path) -> Result<Option<Self>> {
        let root = canonical_vault_root(root)?;
        let dir = index_dir(&root)?;
        Ok(open_reader(&dir)?.map(|conn| Self { conn, root }))
    }

    /// Best `limit` files for `query`, each verified against the disk before it is returned.
    pub fn search(&self, query: &str, limit: usize) -> Result<Found> {
        Ok(search::search(&self.conn, &self.root, query, limit)?)
    }

    /// The files indexed and their bytes as the last pass saw them, read from the index alone:
    /// nothing in the vault is opened or listed.
    pub fn indexed_text(&self) -> Result<(u64, u64)> {
        let (count, bytes): (i64, i64) = self.conn.query_row(
            "SELECT count(*), coalesce(sum(size), 0) FROM files",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;
        Ok((
            u64::try_from(count).unwrap_or(0),
            u64::try_from(bytes).unwrap_or(0),
        ))
    }
}

/// How many times a writer recreates its folder after a delete removed it while the writer waited.
const RECREATE_ATTEMPTS: usize = 3;

/// Creates the index folder and takes its writer lock; the marker is written under the lock, so a
/// folder a sweep emptied while this waited is marked again before anything is written.
fn lock_index_dir(dir: &Path) -> Result<lifecycle::WriterLock> {
    let mut attempt = 0;
    loop {
        create_index_dir(dir)?;
        match lock_writer(dir) {
            Ok(lock) => {
                create_index_dir(dir)?;
                return Ok(lock);
            }
            Err(error)
                if error.kind() == std::io::ErrorKind::NotFound && attempt < RECREATE_ATTEMPTS =>
            {
                attempt += 1;
            }
            Err(error) => return Err(error.into()),
        }
    }
}

/// The key folder for `root`, spelled as `sync` spells it while the folder exists.
fn dir_for(root: &Path) -> Result<PathBuf> {
    Ok(index_dir(
        &canonical_vault_root(root).unwrap_or_else(|_| root.to_path_buf()),
    )?)
}

/// Moves a damaged index aside so the next `sync` rebuilds it.
pub fn set_aside_damaged(root: &Path) -> Result<()> {
    let dir = dir_for(root)?;
    let _lock = lock_writer(&dir)?;
    Ok(set_aside(&dir)?)
}

/// Deletes one vault's index, or every vault's when `root` is `None`; a vault folder that no
/// longer exists is found by the path it had. Each folder is deleted under its writer lock, so a
/// running build finishes its commit first. A folder that holds files the index never writes is
/// left in place and reported as an error, never as deleted.
pub fn delete(root: Option<&Path>) -> Result<()> {
    // Counted even where no folder exists yet, so a first row batch still in flight writes nothing.
    match root {
        Some(root) => lifecycle::count_deletion(Some(&dir_for(root)?)),
        None => lifecycle::count_deletion(None),
    }
    let top = location::indexes_top()?;
    let mut folders = match root {
        Some(root) => {
            let dir = dir_for(root)?;
            dir.file_name()
                .map_or_default(|key| formats::every_copy(&top, key))
        }
        None => formats::every_parent(&top)
            .iter()
            .flat_map(|parent| {
                let mut found = lifecycle::index_folders(parent);
                found.extend(lifecycle::key_folders(parent));
                found
            })
            .collect(),
    };
    folders.sort();
    folders.dedup();
    let mut kept = Vec::new();
    for folder in &folders {
        if !folder.exists() {
            continue;
        }
        // A writer between statements can hold a file SQLite makes and removes again (a
        // `-journal`), so a folder holding index data is judged again once its lock is held.
        if !lifecycle::is_index_folder(folder) && !lifecycle::holds_index(folder) {
            continue;
        }
        let lock = match lock_writer(folder) {
            Ok(lock) => lock,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(error) => return Err(error.into()),
        };
        // Under the lock, kept only for what it holds. The writer that held the lock first may have
        // deleted the folder itself (a row batch that finds a Delete counted since its lookup
        // does); on Windows its lock goes before its lock file, so this one then finds the folder
        // gone or holding only that file, marker and all removed, and finishes the deletion.
        if lifecycle::holds_foreign_entry(folder) {
            kept.push(folder.display().to_string());
            continue;
        }
        lifecycle::delete_locked(folder, lock)?;
    }
    if root.is_none() {
        // Each removed only when nothing else was left in it.
        for format_folder in formats::format_folders(&top) {
            formats::remove_if_emptied(&format_folder);
        }
        let _ = std::fs::remove_dir(&top);
    }
    if kept.is_empty() {
        Ok(())
    } else {
        Err(Error::Io(std::io::Error::other(format!(
            "left in place, because they hold files the index never writes: {}",
            kept.join(", ")
        ))))
    }
}

/// Bytes on disk for one vault's index, or for every vault's when `root` is `None`, counting every
/// index that answers searches, deletable or not, in every build's folder.
pub fn stored_bytes(root: Option<&Path>) -> Result<u64> {
    let top = location::indexes_top()?;
    let folders: Vec<PathBuf> = match root {
        Some(root) => dir_for(root)?
            .file_name()
            .map_or_default(|key| formats::every_copy(&top, key))
            .into_iter()
            .filter(|dir| lifecycle::holds_index(dir))
            .collect(),
        None => formats::every_parent(&top)
            .iter()
            .flat_map(|parent| lifecycle::key_folders(parent))
            .collect(),
    };
    Ok(folders.iter().map(|dir| lifecycle::folder_bytes(dir)).sum())
}

/// Vault folders with an index on this computer, in any build's folder.
pub fn stored_vaults() -> Result<usize> {
    let keys: HashSet<std::ffi::OsString> = formats::every_parent(&location::indexes_top()?)
        .iter()
        .flat_map(|parent| lifecycle::key_folders(parent))
        .filter_map(|dir| dir.file_name().map(std::ffi::OsStr::to_os_string))
        .collect();
    Ok(keys.len())
}

/// Deletes the index of every vault whose folder is gone or that was not opened for fourteen days.
pub fn sweep_orphans() -> Result<usize> {
    Ok(formats::sweep_orphans(&indexes_root()?, SystemTime::now()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn insert_row(conn: &Connection, path: &str, stamp: Stamp, read_at_ns: i64) {
        conn.execute(
            "INSERT INTO files(path, mtime_ns, size, ctime_ns, read_at_ns, sha256) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![path, stamp.mtime_ns, stamp.size, stamp.ctime_ns, read_at_ns, vec![0u8; 32]],
        )
        .unwrap();
    }

    /// The row's stamp equals the file's here, so only the read time decides; on macOS and Linux a
    /// rewrite also moves the change time, which would hide a missing window check.
    #[test]
    fn a_row_read_within_two_seconds_of_its_edit_is_checked_by_hash() {
        let vault_temp = tempfile::tempdir().expect("a temporary folder");
        let vault = vault_temp.path().join("vault-index-racy");
        std::fs::create_dir_all(&vault).unwrap();
        let vault = std::fs::canonicalize(&vault).unwrap();
        std::fs::write(vault.join("a.md"), "지도").unwrap();
        std::fs::write(vault.join("b.md"), "map").unwrap();
        let stamp_of = |name: &str| Stamp::of_regular_file(&vault.join(name)).unwrap();
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(include_str!("../sql/search.sql"))
            .unwrap();
        let (a, b) = (stamp_of("a.md"), stamp_of("b.md"));
        insert_row(&conn, "a.md", a, a.mtime_ns);
        insert_row(
            &conn,
            "b.md",
            b,
            b.mtime_ns + i64::try_from(confined_files::SETTLE_NANOSECONDS).unwrap(),
        );
        let files = vec!["a.md".to_string(), "b.md".to_string()];
        let plan = stamp_pass(&conn, &vault, &files).unwrap();
        let racy: Vec<_> = plan
            .work
            .iter()
            .map(|work| (work.path, work.racy_sha.is_some()))
            .collect();
        assert_eq!(
            racy,
            vec![("a.md", true)],
            "only the row read inside the window is re-checked"
        );
        assert_eq!(plan.unchanged, 1);
    }

    /// Past three threads the opens of one volume only add system CPU, on any machine.
    #[test]
    fn no_more_than_three_threads_stat_and_read_however_many_cores() {
        assert!((1..=3).contains(&worker_count()), "{}", worker_count());
    }

    #[test]
    fn a_duplicate_listing_is_indexed_once() {
        let vault_temp = tempfile::tempdir().expect("a temporary folder");
        let vault = vault_temp.path().join("vault-index-dup");
        std::fs::create_dir_all(&vault).unwrap();
        std::fs::write(vault.join("a.md"), "지도").unwrap();
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(include_str!("../sql/search.sql"))
            .unwrap();
        let files = vec!["a.md".to_string(), "a.md".to_string()];
        let plan = stamp_pass(&conn, &vault, &files).unwrap();
        assert_eq!((plan.listed, plan.work.len()), (1, 1));
    }
}
