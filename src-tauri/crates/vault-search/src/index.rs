//! The app's door to `vault-index`: one background build per vault, the app's own folder walk
//! passed in, and a search that never creates an index. The WebView holds the on/off choice and
//! sends it with every command; off means no index files exist.

use confined_files::{WalkedKind, vault_walk_lists};
use granted_vault::blocking::run_blocking;
use granted_vault::{GrantedVault, VaultChangeBatch, VaultPathKind};
use serde::Serialize;
use std::collections::{BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex, Once, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use vault_index::{Check, ListedFile, Progress, Searcher, Volume};

const MAX_HITS: usize = 5000;
/// Delete waits this long for a running build to reach its next commit and stop.
const STOP_WAIT: Duration = Duration::from_secs(10);

#[derive(Default)]
struct VaultEntry {
    progress: Progress,
    running: AtomicBool,
    /// A pass was asked for while one ran; one more follows, however many requests arrived.
    again: AtomicBool,
    /// The first build of each launch runs SQLite's integrity check.
    checked: AtomicBool,
    /// Deleted from Settings: nothing rebuilds it until the folder is opened again.
    paused: AtomicBool,
    /// The last walk stopped at the app's file or depth limit, so the index covers part of the folder.
    truncated: AtomicBool,
    /// What the next pass must do. A pass takes it, and one that does not finish asks for a full walk.
    pending: Mutex<Pending>,
    /// The app's watcher runs on this folder, so a change it did not report did not happen there.
    watched: AtomicBool,
    searcher: Mutex<Option<Searcher>>,
    failure: Mutex<Option<Failure>>,
    /// The path the WebView first named this folder by; every window hears every update and keeps
    /// the ones that name its folder.
    shown_as: OnceLock<String>,
    /// State and progress as last sent, so a status that did not move is not sent again.
    sent: Mutex<Option<Shown>>,
}

impl VaultEntry {
    fn require_full_walk(&self) {
        *lock(&self.pending) = Pending::Everything;
    }
}

type Shown = (IndexState, u64, u64);

/// Why the last pass failed; the message itself goes to the log.
#[derive(Clone, Copy, Debug)]
enum Failure {
    /// The folder could not be listed.
    Walk,
    /// The index could not be opened or written.
    Index,
}

/// What the next pass must bring in line.
#[derive(Debug, Default, PartialEq, Eq)]
enum Pending {
    Nothing,
    /// Notes the walk lists, each created, changed or removed.
    Notes(BTreeSet<String>),
    /// Something only a walk can apply: no pass has finished since the folder was opened or the
    /// watcher started, the index is gone, a folder came, went or was renamed, a cache tag moved,
    /// the watcher dropped events, or the batch was too large to be worth taking path by path.
    #[default]
    Everything,
}

/// Past this many reported notes a full pass (one `stat` per file) costs about as much.
const PENDING_MAX_NOTES: usize = 2_000;

impl Pending {
    fn add(&mut self, root: &Path, batch: &VaultChangeBatch) {
        if batch.rescan {
            *self = Self::Everything;
        }
        for change in &batch.changes {
            if matches!(self, Self::Everything) {
                return;
            }
            let path = change.path.as_str();
            if path.starts_with(".ontology-atlas/") {
                continue;
            }
            let note = path.ends_with(".md");
            match change.kind {
                // A note, or a name that was one: the index stats it and keeps or drops its row.
                _ if note && change.kind != VaultPathKind::Directory => {
                    if vault_walk_lists(root, path).is_some_and(|kind| is_indexed(kind, path)) {
                        self.note(path);
                    }
                }
                // An image or a raw source that is not Markdown changes nothing the index reads,
                // unless it is the tag that prunes its folder.
                VaultPathKind::File if !path.ends_with(confined_files::VAULT_CACHE_DIR_TAG) => {}
                _ => *self = Self::Everything,
            }
        }
    }

    fn note(&mut self, path: &str) {
        if matches!(self, Self::Nothing) {
            *self = Self::Notes(BTreeSet::new());
        }
        if let Self::Notes(notes) = self {
            notes.insert(path.to_string());
            if notes.len() > PENDING_MAX_NOTES {
                *self = Self::Everything;
            }
        }
    }
}

/// Takes what the watcher reported for a folder the index already keeps, so the next pass reads
/// only those notes. A folder never indexed this launch is left alone.
pub fn note_changes(root: &Path, batch: &VaultChangeBatch) {
    let known = lock(entries()).get(root).cloned();
    if let Some(entry) = known {
        lock(&entry.pending).add(root, batch);
    }
}

/// The watcher started on `root`, or (`false`) stopped watching it; a stop or a watcher error
/// leaves a full pass due.
pub fn note_watching(root: &Path, watching: bool) {
    let entry = entry(root);
    entry.watched.store(watching, Ordering::Release);
    entry.require_full_walk();
}

/// Carries an [`IndexUpdate`]: as a pass starts, while its progress moves, after it changed what a
/// search finds, and when it ends, each only when the status moved or rows changed. The WebView
/// reads the status once on mount and takes every later one from here.
const INDEX_UPDATED_EVENT: &str = "vault-index-updated";

/// While a pass runs, progress is sent at most this often, and only when it moved.
const PROGRESS_EVERY: Duration = Duration::from_millis(400);

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct IndexUpdate {
    root_path: String,
    status: VaultIndexStatus,
    /// The pass indexed, removed or rebuilt rows, so an open query asks again.
    changed: bool,
}

/// The folder's status to send, or `None` when it shows what was last sent and no rows changed.
fn update_if_moved(root: &Path, entry: &VaultEntry, changed: bool) -> Option<IndexUpdate> {
    let status = status_of(Some(root), true);
    let shown = (status.state, status.indexed, status.total);
    let mut sent = lock(&entry.sent);
    if !changed && *sent == Some(shown) {
        return None;
    }
    *sent = Some(shown);
    let root_path = entry
        .shown_as
        .get()
        .cloned()
        .unwrap_or_else(|| root.to_string_lossy().into_owned());
    Some(IndexUpdate {
        root_path,
        status,
        changed,
    })
}

/// Records the spelling the WebView uses for `root`, the first one winning.
fn shown_entry(root: &Path, root_path: &str) -> Arc<VaultEntry> {
    let entry = entry(root);
    entry.shown_as.get_or_init(|| root_path.to_string());
    entry
}

fn entries() -> &'static Mutex<HashMap<PathBuf, Arc<VaultEntry>>> {
    static ENTRIES: OnceLock<Mutex<HashMap<PathBuf, Arc<VaultEntry>>>> = OnceLock::new();
    ENTRIES.get_or_init(Default::default)
}

fn entry(root: &Path) -> Arc<VaultEntry> {
    let mut entries = entries()
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    entries.entry(root.to_path_buf()).or_default().clone()
}

fn all_entries() -> Vec<Arc<VaultEntry>> {
    let entries = entries()
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    entries.values().cloned().collect()
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// Once per launch: indexes of folders that are gone or not opened for two weeks are deleted.
fn sweep_orphans_once() {
    static SWEEP: Once = Once::new();
    SWEEP.call_once(|| match vault_index::sweep_orphans() {
        Ok(0) => {}
        Ok(removed) => log::info!("removed {removed} unused vault index folder(s)"),
        Err(error) => log::warn!("vault index sweep failed: {error}"),
    });
}

#[derive(Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
enum IndexState {
    Off,
    Absent,
    Building,
    Ready,
    /// Ready over the part of the folder the walk reached before its limit.
    Partial,
    Paused,
    /// The index could not be opened or written.
    Unavailable,
    /// The folder could not be listed, so nothing could be indexed.
    Unreadable,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct VaultIndexStatus {
    state: IndexState,
    indexed: u64,
    total: u64,
    /// This vault's index files, WAL files included.
    size_bytes: u64,
    /// Every vault's index on this computer.
    all_bytes: u64,
    vaults: usize,
}

pub(super) fn granted_root(root_path: &str) -> Result<PathBuf, String> {
    GrantedVault::named(root_path).map(GrantedVault::into_path)
}

fn status_of(root: Option<&Path>, enabled: bool) -> VaultIndexStatus {
    let all_bytes = vault_index::stored_bytes(None).unwrap_or(0);
    let vaults = vault_index::stored_vaults().unwrap_or(0);
    let Some(root) = root else {
        let state = if enabled {
            IndexState::Absent
        } else {
            IndexState::Off
        };
        return VaultIndexStatus {
            state,
            indexed: 0,
            total: 0,
            size_bytes: 0,
            all_bytes,
            vaults,
        };
    };
    let entry = entry(root);
    let size_bytes = vault_index::stored_bytes(Some(root)).unwrap_or(0);
    let state = if !enabled {
        IndexState::Off
    } else if (entry.progress.is_building() || entry.running.load(Ordering::Relaxed))
        && (size_bytes == 0 || entry.progress.indexed() < entry.progress.total())
    {
        // A stamp pass over an index that is already complete stays quiet; only files still
        // waiting to be indexed make the palette say it is indexing.
        IndexState::Building
    } else if entry.paused.load(Ordering::Relaxed) {
        IndexState::Paused
    } else if let Some(failure) = lock(&entry.failure).as_ref() {
        match failure {
            Failure::Walk => IndexState::Unreadable,
            Failure::Index => IndexState::Unavailable,
        }
    } else if size_bytes > 0 && entry.truncated.load(Ordering::Relaxed) {
        IndexState::Partial
    } else if size_bytes > 0 {
        IndexState::Ready
    } else {
        IndexState::Absent
    };
    VaultIndexStatus {
        state,
        indexed: entry.progress.indexed(),
        total: entry.progress.total(),
        size_bytes,
        all_bytes,
        vaults,
    }
}

/// Starts a pass unless one is running, in which case exactly one more follows it.
fn request_pass(app: AppHandle, root: PathBuf, entry: Arc<VaultEntry>) {
    if entry.running.swap(true, Ordering::AcqRel) {
        entry.again.store(true, Ordering::Release);
        return;
    }
    let spawned = std::thread::Builder::new()
        .name("vault-index".into())
        .spawn(move || {
            let send = |update: IndexUpdate| {
                let _ = app.emit(INDEX_UPDATED_EVENT, &update);
            };
            loop {
                entry.again.store(false, Ordering::Release);
                if run_reported_pass(&root, &entry, &send, PROGRESS_EVERY) {
                    super::vectors::after_index_pass(&root);
                }
                let paused = || entry.paused.load(Ordering::Acquire);
                if !paused() && entry.again.load(Ordering::Acquire) {
                    continue;
                }
                entry.running.store(false, Ordering::Release);
                // A request that arrived between the check above and the store must not be lost.
                if paused()
                    || !entry.again.load(Ordering::Acquire)
                    || entry.running.swap(true, Ordering::AcqRel)
                {
                    break;
                }
            }
            // No pass runs now, so the state the last pass left is what the folder shows.
            if let Some(update) = update_if_moved(&root, &entry, false) {
                send(update);
            }
        });
    if let Err(error) = spawned {
        log::warn!("vault index thread did not start: {error}");
    }
}

/// How many `stat` calls the walks of this thread made; a test counts a pass's file system work.
#[cfg(test)]
mod stat_count {
    use std::cell::Cell;

    thread_local! {
        static STATS: Cell<usize> = const { Cell::new(0) };
    }

    pub(super) fn add() {
        STATS.with(|stats| stats.set(stats.get() + 1));
    }

    pub(super) fn take() -> usize {
        STATS.with(|stats| stats.replace(0))
    }
}

/// One `lstat` of a listed file, relative to its open folder on Unix and free on Windows; `None`
/// for a file held in memory, which this walk of a granted folder never meets.
fn listed_metadata(file: &confined_files::WalkedFile<'_>) -> Option<std::fs::Metadata> {
    #[cfg(test)]
    stat_count::add();
    match &file.entry {
        confined_files::WalkedEntry::Disk(entry) => entry.metadata().ok(),
        confined_files::WalkedEntry::Held(_) => None,
    }
}

/// The folder walk's notes with the stamps it read, and whether it stopped at its limit.
pub(super) struct Walked {
    pub(super) files: Vec<ListedFile>,
    truncated: bool,
}

impl Walked {
    pub(super) fn paths(self) -> Vec<String> {
        self.files.into_iter().map(|file| file.path).collect()
    }
}

/// Whether the index reads a file the walk lists: every Markdown file, a note or a raw source
/// kept as Markdown; never an image or another raw source.
fn is_indexed(kind: WalkedKind, relative: &str) -> bool {
    match kind {
        WalkedKind::Note => true,
        WalkedKind::Source => relative.ends_with(".md"),
        WalkedKind::Image => false,
    }
}

/// The Markdown files of the vault by the one vault walk, each with the stamp its listing read:
/// one `stat` per file, which the index takes instead of its own.
pub(super) fn markdown_files(root: &Path) -> Result<Walked, String> {
    let volume = Volume::of(root);
    let mut files = Vec::new();
    let outcome = confined_files::walk_vault_files(root, &mut |file| {
        if !is_indexed(file.kind, file.relative) {
            return;
        }
        let Some(metadata) = listed_metadata(&file) else {
            return;
        };
        files.push(ListedFile {
            path: file.relative.to_string(),
            stamp: volume.stamp_listed(&metadata),
        });
    })
    .map_err(|err| err.to_string())?;
    Ok(Walked {
        files,
        // A folder the walk could not list leaves notes out as a limit does.
        truncated: outcome.partial.is_some() || outcome.met_unreadable_folder(),
    })
}

/// What one pass does: walk and bring every note in line, take only the notes the watcher
/// reported, or nothing, when the watcher reported nothing on a volume whose every change it sees.
#[derive(Debug, PartialEq, Eq)]
enum PassKind {
    Full,
    Notes(Vec<String>),
    Skip,
}

fn pass_kind(root: &Path, entry: &VaultEntry) -> PassKind {
    let pending = std::mem::replace(&mut *lock(&entry.pending), Pending::Nothing);
    // A partial walk's limit decides which notes are in, which only a walk can apply.
    if entry.truncated.load(Ordering::Relaxed) {
        return PassKind::Full;
    }
    match pending {
        Pending::Notes(notes) => PassKind::Notes(notes.into_iter().collect()),
        // The slow poll and focus checks ask too; on a network or FAT volume the watcher may miss
        // a change, so only a local volume the watcher covers skips the walk.
        Pending::Nothing if entry.watched.load(Ordering::Acquire) && Volume::of(root).vouches() => {
            PassKind::Skip
        }
        Pending::Everything | Pending::Nothing => PassKind::Full,
    }
}

/// One pass with its status sent: as it starts and while its progress moves (see [`reported`]),
/// then with `changed` when it changed what a search finds. A pass with nothing to do sends nothing.
fn run_reported_pass(
    root: &Path,
    entry: &VaultEntry,
    send: &(dyn Fn(IndexUpdate) + Sync),
    every: Duration,
) -> bool {
    let kind = pass_kind(root, entry);
    if kind == PassKind::Skip {
        return false;
    }
    let changed = reported(root, entry, send, every, || run_pass(root, entry, kind));
    if changed {
        // An open query asks again now rather than when the document list next reloads.
        if let Some(update) = update_if_moved(root, entry, true) {
            send(update);
        }
    }
    changed
}

/// Runs `pass` beside a reporter that sends the folder's status as the pass starts and then, at
/// most every `every`, when its progress moved. The reporter ends the moment the pass does.
fn reported<T>(
    root: &Path,
    entry: &VaultEntry,
    send: &(dyn Fn(IndexUpdate) + Sync),
    every: Duration,
    pass: impl FnOnce() -> T,
) -> T {
    let progress = || {
        (
            entry.progress.indexed(),
            entry.progress.total(),
            entry.progress.is_building(),
        )
    };
    let mut seen = progress();
    if let Some(update) = update_if_moved(root, entry, false) {
        send(update);
    }
    let (done, finished) = mpsc::channel::<()>();
    std::thread::scope(|scope| {
        let reporter = std::thread::Builder::new()
            .name("vault-index-progress".into())
            .spawn_scoped(scope, move || {
                while finished.recv_timeout(every) == Err(RecvTimeoutError::Timeout) {
                    let now = progress();
                    if now == seen {
                        continue;
                    }
                    seen = now;
                    if let Some(update) = update_if_moved(root, entry, false) {
                        send(update);
                    }
                }
            });
        if let Err(error) = reporter {
            log::warn!("vault index progress reporter did not start: {error}");
        }
        let out = pass();
        drop(done);
        out
    })
}

fn run_pass(root: &Path, entry: &VaultEntry, kind: PassKind) -> bool {
    match kind {
        PassKind::Skip => false,
        PassKind::Notes(notes) => match run_changed_pass(root, entry, &notes) {
            Some(changed) => changed,
            None => run_pass_with(root, entry, markdown_files(root)),
        },
        PassKind::Full => run_pass_with(root, entry, markdown_files(root)),
    }
}

fn pass_check(entry: &VaultEntry) -> Check {
    if entry.checked.swap(true, Ordering::AcqRel) {
        Check::IfInterrupted
    } else {
        Check::Always
    }
}

/// The notes the watcher reported, alone. `None` when only a full pass can answer: the index was
/// just made or set aside, or it failed; the full pass that follows reports a failure itself.
fn run_changed_pass(root: &Path, entry: &VaultEntry, notes: &[String]) -> Option<bool> {
    let check = pass_check(entry);
    match vault_index::sync_changed(root, notes, &entry.progress, check) {
        Ok(report) => {
            *lock(&entry.failure) = None;
            log_oversized(&report);
            Some(report.indexed + report.removed > 0)
        }
        Err(vault_index::Error::Cancelled) => {
            entry.require_full_walk();
            Some(false)
        }
        Err(_) => None,
    }
}

/// A note past the size cap is left out of the index; the log says how many, never which (a
/// name is meaning).
fn log_oversized(report: &vault_index::SyncReport) {
    if !report.oversized.is_empty() {
        log::warn!(
            "vault index: {} note(s) over {} bytes left out",
            report.oversized.len(),
            vault_index::VAULT_NOTE_MAX_BYTES
        );
    }
}

/// Whether the pass changed what a search can find. A walk that fails is reported, not waited on.
fn run_pass_with(root: &Path, entry: &VaultEntry, walked: Result<Walked, String>) -> bool {
    let files = match walked {
        Ok(walked) => {
            entry.truncated.store(walked.truncated, Ordering::Relaxed);
            walked.files
        }
        Err(error) => {
            log::warn!("vault index walk failed: {error}");
            *lock(&entry.failure) = Some(Failure::Walk);
            entry.require_full_walk();
            return false;
        }
    };
    let check = pass_check(entry);
    let started = Instant::now();
    let mut outcome = vault_index::sync_listed(root, &files, &entry.progress, check);
    if outcome.as_ref().is_err_and(vault_index::Error::is_damage) {
        *lock(&entry.searcher) = None;
        outcome = vault_index::set_aside_damaged(root).and_then(|()| {
            vault_index::sync_listed(root, &files, &entry.progress, Check::IfInterrupted)
        });
    }
    match outcome {
        Ok(report) => {
            *lock(&entry.failure) = None;
            log_oversized(&report);
            if report.repair != vault_index::Repair::default() {
                *lock(&entry.searcher) = None;
                log::info!("vault index rebuilt: {:?}", report.repair);
            }
            if report.indexed + report.removed > 0 {
                log::info!(
                    "vault index: {} file(s) indexed, {} removed of {} in {:?}",
                    report.indexed,
                    report.removed,
                    report.files,
                    started.elapsed()
                );
            }
            report.indexed + report.removed > 0 || report.repair.created
        }
        Err(vault_index::Error::Cancelled) => {
            entry.require_full_walk();
            false
        }
        Err(error) => {
            // The error names no vault content: SQLite and I/O messages carry codes and paths
            // inside the cache folder only.
            log::warn!("vault index unavailable: {error}");
            *lock(&entry.failure) = Some(Failure::Index);
            entry.require_full_walk();
            false
        }
    }
}

/// What the WebView shows: state, progress and size. Never creates an index.
#[tauri::command]
pub async fn vault_index_status(
    root_path: Option<String>,
    enabled: bool,
) -> Result<VaultIndexStatus, String> {
    run_blocking(move || {
        sweep_orphans_once();
        let root = root_path.as_deref().map(granted_root).transpose()?;
        if let (Some(root), Some(root_path)) = (root.as_deref(), root_path.as_deref()) {
            shown_entry(root, root_path);
        }
        Ok(status_of(root.as_deref(), enabled))
    })
    .await
}

/// A stamp pass on a background thread, from vault open, the watcher and the slow poll. With
/// `enabled` false every index is deleted instead. `opened` marks a fresh open of the folder,
/// which ends a pause left by Delete.
#[tauri::command]
pub async fn vault_index_sync(
    app: AppHandle,
    root_path: String,
    enabled: bool,
    opened: bool,
) -> Result<VaultIndexStatus, String> {
    run_blocking(move || {
        sweep_orphans_once();
        let root = granted_root(&root_path)?;
        if !enabled {
            delete_every_index()?;
            return Ok(status_of(Some(&root), false));
        }
        let entry = shown_entry(&root, &root_path);
        if opened {
            entry.paused.store(false, Ordering::Release);
            entry.require_full_walk();
        }
        if !entry.paused.load(Ordering::Acquire) {
            request_pass(app, root.clone(), entry);
        }
        Ok(status_of(Some(&root), true))
    })
    .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct VaultIndexHit {
    path: String,
    rank: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultIndexAnswer {
    hits: Vec<VaultIndexHit>,
    status: VaultIndexStatus,
}

/// Ranked paths for `query`, best first, from what is indexed so far. Each hit's file still
/// matches its row; the WebView reads the files to show the matching lines.
#[tauri::command]
pub async fn vault_index_search(
    app: AppHandle,
    root_path: String,
    query: String,
    limit: usize,
    enabled: bool,
) -> Result<VaultIndexAnswer, String> {
    run_blocking(move || {
        let root = granted_root(&root_path)?;
        if !enabled {
            return Ok(VaultIndexAnswer {
                hits: Vec::new(),
                status: status_of(Some(&root), false),
            });
        }
        let entry = shown_entry(&root, &root_path);
        let outcome = search_index(&root, &entry, &query, limit.min(MAX_HITS))
            .map_err(|error| error.to_string())?;
        if outcome.needs_index_pass && !entry.paused.load(Ordering::Acquire) {
            request_pass(app, root.clone(), entry);
        }
        Ok(VaultIndexAnswer {
            hits: outcome
                .hits
                .into_iter()
                .map(|hit| VaultIndexHit {
                    path: hit.path,
                    rank: hit.rank,
                })
                .collect(),
            status: status_of(Some(&root), true),
        })
    })
    .await
}

/// What the index answers now, and whether a pass has to run before it can answer in full.
struct SearchOutcome {
    hits: Vec<vault_index::Hit>,
    needs_index_pass: bool,
}

/// Searches the index as it is; a damaged one is set aside for the pass that is then due.
fn search_index(
    root: &Path,
    entry: &VaultEntry,
    query: &str,
    limit: usize,
) -> vault_index::Result<SearchOutcome> {
    // An open query searches again each time a pass ends, so after one that failed only the watcher,
    // the poll and an opened folder try again.
    let no_hits_until_indexed = SearchOutcome {
        hits: Vec::new(),
        needs_index_pass: lock(&entry.failure).is_none(),
    };
    match search_entry(root, entry, query, limit) {
        Ok(Some(found)) => Ok(SearchOutcome {
            needs_index_pass: found.stale > 0,
            hits: found.hits,
        }),
        Ok(None) => {
            if !entry.progress.is_building() {
                entry.require_full_walk();
            }
            Ok(no_hits_until_indexed)
        }
        Err(error) if error.is_damage() => {
            *lock(&entry.searcher) = None;
            let is_set_aside = vault_index::set_aside_damaged(root).is_ok();
            // Only now, or a pass that began before could take it and leave its index set aside.
            entry.require_full_walk();
            Ok(SearchOutcome {
                needs_index_pass: is_set_aside && no_hits_until_indexed.needs_index_pass,
                ..no_hits_until_indexed
            })
        }
        Err(error) => Err(error),
    }
}

fn search_entry(
    root: &Path,
    entry: &VaultEntry,
    query: &str,
    limit: usize,
) -> vault_index::Result<Option<vault_index::Found>> {
    let mut searcher = lock(&entry.searcher);
    if searcher.is_none() {
        *searcher = Searcher::open(root)?;
    }
    match searcher.as_ref() {
        Some(open) => open.search(query, limit).map(Some),
        None => Ok(None),
    }
}

/// Stops every build, closes every connection, then deletes every vault's index.
fn delete_every_index() -> Result<(), String> {
    delete_indexes(None)
}

/// The index of a folder that left the app's list, whose files may be gone from the disk.
pub fn delete_index(root: &Path) -> Result<(), String> {
    delete_indexes(Some(root))
}

/// Stops and deletes one vault's index, or every vault's when `root` is `None`. Each stays
/// deleted until its folder is opened again.
fn delete_indexes(root: Option<&Path>) -> Result<(), String> {
    let entries = match root {
        Some(root) => vec![entry(root)],
        None => all_entries(),
    };
    for entry in &entries {
        entry.paused.store(true, Ordering::Release);
        entry.progress.request_cancel();
    }
    let started = Instant::now();
    while entries
        .iter()
        .any(|entry| entry.running.load(Ordering::Acquire))
        && started.elapsed() < STOP_WAIT
    {
        std::thread::sleep(Duration::from_millis(20));
    }
    for entry in &entries {
        *lock(&entry.searcher) = None;
        *lock(&entry.failure) = None;
    }
    super::vectors::with_jobs_stopped(root, || vault_index::delete(root))
        .map_err(|error| error.to_string())
}

/// Settings' Delete: the open folder's index, or every folder's when none is open. It stays
/// deleted until its folder is opened again.
#[tauri::command]
pub async fn vault_index_clear(
    root_path: Option<String>,
    enabled: bool,
) -> Result<VaultIndexStatus, String> {
    run_blocking(move || {
        let root = root_path.as_deref().map(granted_root).transpose()?;
        delete_indexes(root.as_deref())?;
        Ok(status_of(root.as_deref(), enabled))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use confined_files::fault_points::FaultRun;
    use granted_vault::{EnforcedScope, is_recorded_missing};

    fn forget_folder(root_path: &str, staying: &[String]) -> Result<(), String> {
        granted_vault::take_row_off(root_path, staying, delete_index)
    }

    /// The person picked the folder at `root` and opened it.
    fn grant_vault_root(root: &Path) {
        granted_vault::allow_as_one(root);
        granted_vault::opened(root, Some(root));
    }

    fn temp_vault(label: &str) -> crate::test_folder::TestFolder {
        let dir = crate::test_folder::TestFolder::indexed(&format!("index-{label}"));
        std::fs::write(dir.join("a.md"), "quillwort").unwrap();
        dir
    }

    /// Before, a full pass stamped every note twice: the walk's `stat`, then the index's own on up to
    /// six threads, plus a folder check per thread. Now the walk's stamp is the only one. On Windows
    /// the listing's metadata costs no call but carries no change time, so the index stamps each
    /// note itself, once.
    #[test]
    fn a_full_pass_stats_each_note_once() {
        let root = temp_vault("one-stat");
        for index in 0..50 {
            std::fs::create_dir_all(root.join("notes")).unwrap();
            std::fs::write(root.join(format!("notes/n{index}.md")), "quillwort").unwrap();
        }
        std::fs::write(root.join("picture.png"), "png").unwrap();
        std::fs::create_dir_all(root.join("sources")).unwrap();
        std::fs::write(root.join("sources/kept.md"), "quillwort").unwrap();
        std::fs::write(root.join("sources/kept.csv"), "quillwort").unwrap();
        super::stat_count::take();
        let walked = markdown_files(&root).unwrap();
        let walk_stats = super::stat_count::take();
        // The notes, `a.md` and the raw source kept as Markdown, which a search also finds.
        assert_eq!(walked.files.len(), 52);
        let report =
            vault_index::sync_listed(&root, &walked.files, &Progress::default(), Check::Always)
                .unwrap();
        #[cfg(unix)]
        assert_eq!(
            (walk_stats, report.stats),
            (52, 0),
            "one stat per Markdown file, and the image and the other raw source are not stamped"
        );
        #[cfg(windows)]
        {
            assert_eq!(
                walk_stats, 52,
                "the image and the other raw source are not stamped"
            );
            // One per note, and `notes` and `sources` once per stamping thread.
            assert!((52..=58).contains(&report.stats), "{}", report.stats);
        }
        let _ = vault_index::delete(Some(&root));
    }

    fn change(path: &str, kind: VaultPathKind) -> granted_vault::VaultPathChange {
        granted_vault::VaultPathChange {
            path: path.into(),
            kind,
            last_modified: None,
            size: None,
            file_id: None,
        }
    }

    fn batch(changes: Vec<granted_vault::VaultPathChange>) -> VaultChangeBatch {
        VaultChangeBatch {
            root: String::new(),
            changes,
            rescan: false,
        }
    }

    #[test]
    fn the_watcher_s_notes_make_a_pass_of_those_notes_and_a_folder_change_makes_a_full_one() {
        let root = temp_vault("pending");
        let entry = entry(&root);
        let mut pending = Pending::Nothing;
        pending.add(
            &root,
            &batch(vec![
                change("a.md", VaultPathKind::File),
                change("gone.md", VaultPathKind::Missing),
                change("build/skipped.md", VaultPathKind::File),
                change("assets/p.png", VaultPathKind::File),
                change(".ontology-atlas/activity.jsonl", VaultPathKind::File),
            ]),
        );
        *lock(&entry.pending) = pending;
        assert_eq!(
            pass_kind(&root, &entry),
            PassKind::Notes(vec!["a.md".into(), "gone.md".into()])
        );
        for folder_change in [
            change("notes", VaultPathKind::Directory),
            change("moved", VaultPathKind::Missing),
            change("cache/CACHEDIR.TAG", VaultPathKind::File),
            change("old.md", VaultPathKind::Directory),
        ] {
            let mut pending = Pending::Nothing;
            pending.add(
                &root,
                &batch(vec![change("a.md", VaultPathKind::File), folder_change]),
            );
            assert_eq!(pending, Pending::Everything);
        }
        let mut dropped = batch(vec![change("a.md", VaultPathKind::File)]);
        dropped.rescan = true;
        let mut pending = Pending::Nothing;
        pending.add(&root, &dropped);
        assert_eq!(pending, Pending::Everything);
        // Nothing reported: a full pass unless the watcher covers a volume that keeps change times.
        assert_eq!(pass_kind(&root, &entry), PassKind::Full);
        entry.watched.store(true, Ordering::Release);
        let expected = if Volume::of(&root).vouches() {
            PassKind::Skip
        } else {
            PassKind::Full
        };
        assert_eq!(pass_kind(&root, &entry), expected);
        // A first pass of an opened folder always walks it.
        assert_eq!(pass_kind(&root, &VaultEntry::default()), PassKind::Full);
    }

    /// An index built by a full pass over a watched folder, as an open folder at rest has it.
    fn fully_indexed_and_watched(root: &Path) -> Arc<VaultEntry> {
        let entry = entry(root);
        entry.watched.store(true, Ordering::Release);
        let kind = pass_kind(root, &entry);
        assert_eq!(kind, PassKind::Full);
        assert!(run_pass(root, &entry, kind));
        entry
    }

    fn paths_found(root: &Path, entry: &VaultEntry) -> Vec<String> {
        let found = search_index(root, entry, "quillwort", MAX_HITS).unwrap();
        found.hits.into_iter().map(|hit| hit.path).collect()
    }

    #[test]
    fn an_index_that_is_gone_or_damaged_is_built_again_by_the_pass_its_search_asks_for() {
        type Harm = fn(&Path);
        let gone: Harm = |root| vault_index::set_aside_damaged(root).unwrap();
        let damaged: Harm = |root| {
            for file in std::fs::read_dir(vault_index::index_dir(root).unwrap()).unwrap() {
                let path = file.unwrap().path();
                if path.extension().is_some_and(|end| end == "sqlite") {
                    std::fs::write(path, [b'x'; 8192]).unwrap();
                }
            }
        };
        for (label, harm) in [("gone", gone), ("damaged", damaged)] {
            let root = temp_vault(label);
            let entry = fully_indexed_and_watched(&root);
            assert_eq!(paths_found(&root, &entry), ["a.md"]);
            *lock(&entry.searcher) = None;
            harm(&root);
            let answer = search_index(&root, &entry, "quillwort", MAX_HITS).unwrap();
            assert!(answer.hits.is_empty() && answer.needs_index_pass, "{label}");
            let kind = pass_kind(&root, &entry);
            assert_eq!(kind, PassKind::Full, "{label}");
            assert!(run_pass(&root, &entry, kind));
            assert_eq!(paths_found(&root, &entry), ["a.md"], "{label}");
            let _ = vault_index::delete(Some(&root));
        }
    }

    /// A query that stays open searches again whenever a pass ends: with a full disk each search
    /// would start the next walk of the whole folder.
    #[test]
    fn a_search_starts_no_pass_after_one_that_failed() {
        let root = temp_vault("failed-search");
        let entry = fully_indexed_and_watched(&root);
        *lock(&entry.searcher) = None;
        vault_index::set_aside_damaged(&root).unwrap();
        *lock(&entry.failure) = Some(Failure::Index);
        let outcome = search_index(&root, &entry, "quillwort", MAX_HITS).unwrap();
        assert!(!outcome.needs_index_pass);
        // The poll, the watcher or an opened folder still builds it again.
        assert_eq!(pass_kind(&root, &entry), PassKind::Full);
        let _ = vault_index::delete(Some(&root));
    }

    #[test]
    fn notes_a_failed_pass_took_are_indexed_by_the_next_one() {
        let root = temp_vault("failed-pass");
        let entry = fully_indexed_and_watched(&root);
        std::fs::write(root.join("b.md"), "quillwort").unwrap();
        note_changes(&root, &batch(vec![change("b.md", VaultPathKind::File)]));
        assert_eq!(
            pass_kind(&root, &entry),
            PassKind::Notes(vec!["b.md".into()])
        );
        assert!(!run_pass_with(&root, &entry, Err("disk error".into())));
        note_changes(&root, &batch(vec![change("a.md", VaultPathKind::File)]));
        let kind = pass_kind(&root, &entry);
        assert!(run_pass(&root, &entry, kind));
        assert_eq!(paths_found(&root, &entry).len(), 2);
        let _ = vault_index::delete(Some(&root));
    }

    /// The updates a pass sends, kept in order.
    fn recorder() -> (Arc<Mutex<Vec<IndexUpdate>>>, impl Fn(IndexUpdate) + Sync) {
        let updates = Arc::new(Mutex::new(Vec::new()));
        let into = updates.clone();
        (updates, move |update| lock(&into).push(update))
    }

    /// The WebView used to ask for the status every 400 ms while an index was absent or building:
    /// 1,500 asks in ten minutes with no build. Now a pass sends the status itself, and a pass
    /// with nothing new sends nothing.
    #[test]
    fn a_build_sends_its_start_and_its_rows_and_a_quiet_pass_sends_nothing() {
        let root = temp_vault("pushed");
        let entry = shown_entry(&root, "/as/the/webview/spells/it");
        let (updates, send) = recorder();
        // As `request_pass` holds it while its thread runs.
        entry.running.store(true, Ordering::Release);
        // An interval no pass reaches, so only the start and the end are sent.
        let never = Duration::from_secs(3600);

        assert!(run_reported_pass(&root, &entry, &send, never));
        let shown: Vec<_> = lock(&updates)
            .iter()
            .map(|update| (update.status.state, update.changed))
            .collect();
        assert_eq!(
            shown,
            [(IndexState::Building, false), (IndexState::Ready, true)]
        );
        assert!(
            lock(&updates)
                .iter()
                .all(|update| update.root_path == "/as/the/webview/spells/it")
        );

        lock(&updates).clear();
        assert!(!run_reported_pass(&root, &entry, &send, never));
        entry.running.store(false, Ordering::Release);
        assert!(update_if_moved(&root, &entry, false).is_none());
        assert_eq!(lock(&updates).len(), 0, "{:?}", lock(&updates));
        let _ = vault_index::delete(Some(&root));
    }

    #[test]
    fn a_reporter_that_looks_without_pause_sends_a_status_only_when_it_moved() {
        let root = temp_vault("reporter");
        for index in 0..200 {
            std::fs::write(root.join(format!("n{index}.md")), "quillwort").unwrap();
        }
        let entry = entry(&root);
        let (updates, send) = recorder();
        entry.running.store(true, Ordering::Release);
        assert!(run_reported_pass(&root, &entry, &send, Duration::ZERO));
        let shown: Vec<_> = lock(&updates)
            .iter()
            .filter(|update| !update.changed)
            .map(|update| {
                (
                    update.status.state,
                    update.status.indexed,
                    update.status.total,
                )
            })
            .collect();
        assert!(!shown.is_empty());
        assert!(shown.windows(2).all(|pair| pair[0] != pair[1]), "{shown:?}");
        let _ = vault_index::delete(Some(&root));
    }

    #[test]
    fn a_folder_the_person_did_not_choose_is_refused() {
        let granted = temp_vault("granted");
        let other = temp_vault("not-granted");
        let _scope = EnforcedScope::granting(std::slice::from_ref(&granted));
        assert_eq!(granted_root(&granted.to_string_lossy()).unwrap(), granted);
        assert!(granted_root(&other.to_string_lossy()).is_err());
        assert!(granted_root(&granted.join("../not-granted").to_string_lossy()).is_err());
    }

    /// Forgetting reaches only a folder on the app's list: one granted, or one recorded and
    /// missing at launch. A folder never granted, there or deleted, keeps what Atlas holds for it,
    /// and the answer is the same either way.
    #[test]
    fn forgetting_reaches_only_a_listed_folder() {
        let indexed = |root: &Path| {
            let walked = Ok(Walked {
                files: vec![ListedFile {
                    path: "a.md".into(),
                    stamp: None,
                }],
                truncated: false,
            });
            run_pass_with(root, &entry(root), walked);
            assert_eq!(status_of(Some(root), true).state, IndexState::Ready);
        };
        let granted = temp_vault("forget-granted");
        let other = temp_vault("forget-other");
        let gone = temp_vault("forget-gone");
        let stray = temp_vault("forget-stray");
        for root in [&granted, &other, &gone, &stray] {
            indexed(root);
        }
        std::fs::remove_dir_all(&*gone).unwrap();
        std::fs::remove_dir_all(&*stray).unwrap();
        let records = crate::test_folder::TestFolder::plain("forget-records");
        let store = records.join("granted-vault-roots.json");
        let recorded = [&granted, &gone].map(|root| root.to_string_lossy().to_string());
        std::fs::write(&store, serde_json::to_vec(&recorded).unwrap()).unwrap();
        let _scope = EnforcedScope::restoring(&store, &records.join("granted-source-roots.json"));

        let climbed = granted.join("..").join(other.file_name().unwrap());
        for unlisted in [&*other, &*stray, &climbed] {
            let answer = forget_folder(&unlisted.to_string_lossy(), &[]);
            let same = "folder-permission-not-found: no recorded folder grants it";
            assert_eq!(answer, Err(same.into()));
        }
        for unlisted in [&other, &stray] {
            assert_eq!(
                status_of(Some(unlisted), true).state,
                IndexState::Ready,
                "a folder never granted is not forgotten"
            );
        }

        for listed in [&granted, &gone] {
            assert_eq!(forget_folder(&listed.to_string_lossy(), &[]), Ok(()));
            assert_eq!(status_of(Some(listed), true).state, IndexState::Paused);
        }
        assert!(!is_recorded_missing(&gone));
        for unlisted in [&other, &stray] {
            let _ = vault_index::delete(Some(unlisted));
        }
    }

    #[test]
    fn a_granted_folder_whose_record_cannot_be_written_loses_nothing_and_is_said() {
        const NEWER: &[u8] = include_bytes!(
            "../../../tests/fixtures/format-plus-one/grants/granted-vault-roots.json"
        );
        let vault = temp_vault("forget-granted-refused");
        let folder = confined_files::verbatim::canonicalize(&*vault).unwrap();
        run_pass_with(
            &folder,
            &entry(&folder),
            Ok(Walked {
                files: Vec::new(),
                truncated: false,
            }),
        );
        let kept = status_of(Some(&folder), true).state;
        let records = crate::test_folder::TestFolder::plain("forget-granted-refused-records");
        let store = records.join("granted-vault-roots.json");
        let _launch = EnforcedScope::restoring(&store, &records.join("granted-source-roots.json"));
        grant_vault_root(&folder);

        let held = FaultRun::unreadable(&store);
        let refused = forget_folder(&folder.to_string_lossy(), &[]).unwrap_err();
        drop(held);
        assert!(refused.starts_with("folder-list-not-saved"), "{refused}");

        std::fs::write(&store, NEWER).unwrap();
        let refused = forget_folder(&folder.to_string_lossy(), &[]).unwrap_err();
        assert!(refused.starts_with("folder-list-newer"), "{refused}");
        assert_eq!(std::fs::read(&store).unwrap(), NEWER);
        assert_eq!(status_of(Some(&folder), true).state, kept);
    }

    /// The list was a newer Atlas's, or held by another program, since the launch: no folder on it
    /// counts as granted or as missing.
    #[test]
    fn a_folder_on_a_list_this_launch_did_not_read_is_deleted_or_refused_and_never_neither() {
        const NEWER: &[u8] = include_bytes!(
            "../../../tests/fixtures/format-plus-one/grants/granted-vault-roots.json"
        );
        let vault = temp_vault("forget-unread");
        let folder = confined_files::verbatim::canonicalize(&*vault).unwrap();
        let named = folder.to_string_lossy().into_owned();
        run_pass_with(
            &folder,
            &entry(&folder),
            Ok(Walked {
                files: Vec::new(),
                truncated: false,
            }),
        );
        let kept = status_of(Some(&folder), true).state;
        let records = crate::test_folder::TestFolder::plain("forget-unread-records");
        let store = records.join("granted-vault-roots.json");
        let sources = records.join("granted-source-roots.json");

        std::fs::write(&store, NEWER).unwrap();
        {
            let _scope = EnforcedScope::restoring(&store, &sources);
            let never = folder.with_file_name("never-a-folder");
            for name in [&*named, &*never.to_string_lossy()] {
                let refused = forget_folder(name, &[]).unwrap_err();
                assert!(refused.starts_with("folder-list-newer"), "{refused}");
            }
            assert_eq!(status_of(Some(&folder), true).state, kept);
        }

        std::fs::write(&store, serde_json::to_vec(&[&folder]).unwrap()).unwrap();
        let held = FaultRun::unreadable(&store);
        let _scope = EnforcedScope::restoring(&store, &sources);
        let refused = forget_folder(&named, &[]).unwrap_err();
        assert!(refused.starts_with("folder-list-not-saved"), "{refused}");
        assert_eq!(status_of(Some(&folder), true).state, kept);

        drop(held);
        assert_eq!(forget_folder(&named, &[]), Ok(()));
        assert_ne!(status_of(Some(&folder), true).state, kept);
        assert_eq!(std::fs::read(&store).unwrap(), b"[]");
    }

    #[test]
    fn a_missing_folder_whose_record_cannot_be_written_stays_listed_and_loses_nothing() {
        const NEWER: &[u8] = include_bytes!(
            "../../../tests/fixtures/format-plus-one/grants/granted-vault-roots.json"
        );
        let gone = temp_vault("forget-refused");
        let folder = gone.to_path_buf();
        run_pass_with(
            &folder,
            &entry(&folder),
            Ok(Walked {
                files: Vec::new(),
                truncated: false,
            }),
        );
        let before = status_of(Some(&folder), true).state;
        std::fs::remove_dir_all(&*gone).unwrap();
        let records = crate::test_folder::TestFolder::plain("forget-refused-records");
        let store = records.join("granted-vault-roots.json");
        let recorded = serde_json::to_vec(&[&folder]).unwrap();
        std::fs::write(&store, &recorded).unwrap();
        let _scope = EnforcedScope::restoring(&store, &records.join("granted-source-roots.json"));

        std::fs::write(&store, NEWER).unwrap();
        let refused = forget_folder(&folder.to_string_lossy(), &[]).unwrap_err();
        assert!(refused.starts_with("folder-list-newer"), "{refused}");
        assert_eq!(std::fs::read(&store).unwrap(), NEWER);
        assert!(is_recorded_missing(&folder));
        assert_eq!(status_of(Some(&folder), true).state, before);

        std::fs::write(&store, &recorded).unwrap();
        assert_eq!(forget_folder(&folder.to_string_lossy(), &[]), Ok(()));
        assert!(!is_recorded_missing(&folder));
        assert_eq!(std::fs::read(&store).unwrap(), b"[]");
    }

    #[test]
    fn a_walk_that_fails_says_so_instead_of_getting_ready_forever() {
        let root = temp_vault("walk-fails");
        let entry = entry(&root);
        assert!(!run_pass_with(
            &root,
            &entry,
            Err("permission denied".into())
        ));
        assert_eq!(status_of(Some(&root), true).state, IndexState::Unreadable);
        let _ = vault_index::delete(Some(&root));
    }

    /// A folder the walk could not list leaves its notes out as surely as a limit does, so the
    /// index over that walk is partial too.
    #[cfg(unix)]
    #[test]
    fn a_walk_that_could_not_list_a_folder_is_partial() {
        use std::os::unix::fs::PermissionsExt;
        let root = temp_vault("missed-folder");
        let locked = root.join("locked");
        std::fs::create_dir(&locked).unwrap();
        std::fs::write(locked.join("b.md"), "quillwort").unwrap();
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o000)).unwrap();
        let walked = markdown_files(&root);
        let readable_anyway = std::fs::read_dir(&locked).is_ok();
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o755)).unwrap();
        let walked = walked.unwrap();
        if readable_anyway {
            // This process reads a folder with no permission bits (root): nothing to plant.
            return;
        }
        assert!(walked.truncated);
        assert_eq!(walked.paths(), ["a.md"]);
    }

    #[test]
    fn an_index_over_part_of_the_folder_is_not_called_ready() {
        let root = temp_vault("truncated");
        let entry = entry(&root);
        let walked = |truncated| {
            Ok(Walked {
                files: vec![ListedFile {
                    path: "a.md".into(),
                    stamp: None,
                }],
                truncated,
            })
        };
        assert!(run_pass_with(&root, &entry, walked(true)));
        assert_eq!(status_of(Some(&root), true).state, IndexState::Partial);
        run_pass_with(&root, &entry, walked(false));
        assert_eq!(status_of(Some(&root), true).state, IndexState::Ready);
        let _ = vault_index::delete(Some(&root));
    }

    #[cfg(unix)]
    #[test]
    fn a_file_gone_between_the_listing_and_its_stamp_is_left_out() {
        let root_temp = tempfile::tempdir().expect("a temporary folder");
        let root = root_temp.path().join("atlas-walk-gone");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("a.md"), "# A").unwrap();
        std::fs::write(root.join("b.md"), "# B").unwrap();
        let mut entries = Vec::new();
        confined_files::walk_vault_files(&root, &mut |file| {
            if file.relative == "a.md" {
                std::fs::remove_file(root.join("b.md")).unwrap();
            }
            if let Some(metadata) = super::listed_metadata(&file) {
                entries.push((file.relative.to_string(), metadata.len()));
            }
        })
        .unwrap();
        assert_eq!(entries, [("a.md".to_string(), 3)]);
    }
}
