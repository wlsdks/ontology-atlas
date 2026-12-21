//! One vault's undo store, in the app's data folder and never in the vault: the last scan of the
//! vault, the content copies it names, and one record per conversation of the write groups its
//! turns made.
//!
//! A turn begins with a scan, which is the snapshot. Each group closes with another scan, and the
//! files whose hash moved since the scan before are that group, less what a person wrote through
//! the app meanwhile. One turn is open per vault at a time, so the writes of two conversations are
//! never told apart by guesswork: a second turn is refused and runs asking for each write.
//!
//! A writer the app does not see (a sync client, `git pull`, another editor) is counted as the
//! turn's while the turn is open; that is the store's known limit, not a guess it makes.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, Once, OnceLock, PoisonError};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use confined_files::fault_points::{Operation, perform};
use serde::{Deserialize, Serialize};

use crate::content_store::{ContentStore, content_hash};
use crate::conversation_record::{
    ConversationRecord, GroupFile, NotSeen, WriteGroup, changed_files,
};
use crate::cut_short_turn::{CutShortTurn, OpenTurnMark, unlisted_files};
use crate::durable_write::{sweep_partials, write_durably};
use crate::held_back::{HeldBack, held_back};
use crate::undo_error::UndoError;
use crate::vault_scan::{
    FileVersion, ScanCost, VaultScan, below_any, current_hash, current_version, scan, tracks,
};
use crate::vault_writer::VaultWriter;

/// How long a conversation's record is kept after its last change. A count would not do: a mapping
/// run spreads one job over up to a hundred conversations, so the oldest of a running job would go
/// first. Fourteen days is how long the app keeps a folder's index unopened.
pub const KEEP_RECORDS_FOR_DAYS: i64 = 14;
/// The copies the kept records may hold beyond the vault as it stands. Thirty full rewrites of a
/// 20,000-note vault (31 MB) fit; past it the oldest records go, never the newest.
pub const KEEP_COPY_BYTES: u64 = 1 << 30;
const DAY_MS: i64 = 24 * 60 * 60 * 1000;
/// Versions dropped from the scan since the last sweep before the copies are swept again; a sweep
/// lists every copy, so it waits until there is something to find.
const SWEEP_AFTER_DROPPED: usize = 256;
const SCAN_FILE: &str = "vault-scan.json";
const CONTENT_FOLDER: &str = "content";
const CONVERSATIONS_FOLDER: &str = "conversations";
const STORE_KEY_HEX: usize = 16;
const MAX_CONVERSATION_ID_CHARS: usize = 200;
/// How many times a turn's start scans again when the state moved during its scan.
const BEGIN_ATTEMPTS: usize = 4;
/// The record format this build writes; a record names it in `format`, and one without it is 1.
const RECORD_FORMAT: u64 = 1;

/// A conversation record of a larger `format`: this build reads, rewrites and sweeps none of it.
#[derive(Debug)]
struct WrittenByNewerAtlas;

impl std::fmt::Display for WrittenByNewerAtlas {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("the record was written by a newer Atlas and is kept as it is")
    }
}

impl std::error::Error for WrittenByNewerAtlas {}

#[derive(Deserialize)]
struct RecordFormat {
    #[serde(default)]
    format: Option<u64>,
}

enum StoredRecord {
    Readable(ConversationRecord),
    Newer,
    Damaged(serde_json::Error),
}

impl StoredRecord {
    fn parse(bytes: &[u8]) -> Self {
        let newer = serde_json::from_slice::<RecordFormat>(bytes)
            .is_ok_and(|named| named.format.is_some_and(|format| format > RECORD_FORMAT));
        if newer {
            return Self::Newer;
        }
        match serde_json::from_slice(bytes) {
            Ok(record) => Self::Readable(record),
            Err(error) => Self::Damaged(error),
        }
    }
}

/// The records a prune judges. A newer build's record names copies this build cannot read, so
/// while one is here no copy is swept.
struct Records {
    readable: Vec<(PathBuf, ConversationRecord)>,
    holds_newer: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnBegun {
    pub turn_id: String,
    pub cost: ScanCost,
    pub elapsed_ms: u64,
    /// Every copy the store keeps for this vault, after the scan.
    pub store_bytes: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum FileChange {
    Created,
    Modified,
    Deleted,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangedFile {
    pub path: String,
    pub change: FileChange,
    /// Why the file keeps its group from being put back, `None` when it does not.
    pub held_back: Option<HeldBack>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangedGroup {
    pub id: String,
    pub turn: u32,
    pub undone: bool,
    /// An undo of this group was cut short: some of its files are back and some are not, until the
    /// next undo finishes it.
    pub undo_unfinished: bool,
    pub files: Vec<ChangedFile>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversationChanges {
    pub conversation_id: String,
    /// Oldest first.
    pub groups: Vec<ChangedGroup>,
    /// The last turn's final scan failed: its changes are not listed yet and are recorded by the
    /// next turn's start or the next undo.
    pub unrecorded: bool,
    /// The app ended during a turn of this conversation, with writes no group lists.
    pub cut_short: Option<CutShortTurn>,
    /// Folders a turn's scans could not list whole: what changed below them is in no group, and
    /// an undo leaves it as it is.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub not_seen: Vec<NotSeen>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RefusedFile {
    pub path: String,
    pub reason: HeldBack,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RefusedGroup {
    pub id: String,
    /// The files that held the group back.
    pub files: Vec<RefusedFile>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoOutcome {
    pub restored: Vec<String>,
    pub refused: Vec<RefusedGroup>,
    pub changes: ConversationChanges,
}

#[derive(Clone)]
struct OpenTurn {
    conversation_id: String,
    /// The number its groups are recorded under in the conversation's record.
    turn: u32,
    /// The handle the page holds, unique in this launch.
    id: u64,
    /// The agent writes through the app's own write commands (the API-key agent), so what they
    /// write while the turn is open is the agent's, not a person's.
    writes_through_app: bool,
}

/// What a person's write left in a file: its hash and mode, or `None` for a file it removed.
#[derive(Clone)]
struct PersonVersion {
    hash: String,
    mode: Option<u32>,
}

/// A person's write as it was noted: what it left, and the note's place in the order of notes. A
/// scan that began after the note saw the write; one that began before may not have.
#[derive(Clone)]
struct NotedWrite {
    version: Option<PersonVersion>,
    seq: u64,
}

#[derive(Default)]
struct VaultState {
    /// The vault as the last scan found it; loaded from disk on first use. Shared, so a scan reads
    /// it with no lock held.
    scan: Option<Arc<VaultScan>>,
    open: Option<OpenTurn>,
    /// A turn whose last close failed. The scan is still the one before its writes, so the next
    /// close that succeeds records them under it.
    unclosed: Option<OpenTurn>,
    /// Files a person wrote through the app since the last scan, while a turn was open or a scan
    /// ran.
    person_writes: BTreeMap<String, NotedWrite>,
    /// The number of the last note in `person_writes`.
    note_seq: u64,
    /// A person's writes running now, with no lock held. A scan starts once none is and is judged
    /// once those that began during it are noted.
    person_writes_running: usize,
    /// A scan reads the vault with no lock held; a second waits for it.
    scanning: bool,
    /// The folder left the app's list while a turn was open; the store goes when the turn ends.
    forget_when_closed: bool,
    /// This launch has looked for a turn an earlier one left open.
    looked_for_cut_short: bool,
    last_turn_id: u64,
    dropped_versions: usize,
    /// Opened on first use: its index is read once per launch, not once per call.
    content: Option<Arc<ContentStore>>,
}

/// One vault's state, and the signal its waiters wait on: a scan ending or a person's write ending.
struct StateCell {
    state: Mutex<VaultState>,
    changed: Condvar,
    /// The store's leftover temporary files are swept once per launch, on first use.
    swept: Once,
}

type Guard<'s> = MutexGuard<'s, VaultState>;

impl Default for StateCell {
    fn default() -> Self {
        Self {
            state: Mutex::default(),
            changed: Condvar::new(),
            swept: Once::new(),
        }
    }
}

impl StateCell {
    fn lock(&self) -> Guard<'_> {
        lock(&self.state)
    }

    fn wait_until<'s>(
        &'s self,
        guard: Guard<'s>,
        mut ready: impl FnMut(&mut VaultState) -> bool,
    ) -> Guard<'s> {
        self.changed
            .wait_while(guard, |state| !ready(state))
            .unwrap_or_else(PoisonError::into_inner)
    }
}

/// Clears `scanning` when a scan panics, so no waiter waits forever. A scan that returns clears it
/// itself, under the lock its caller keeps until the scan is committed: a second scan must start
/// from the baseline the first one leaves.
struct ScanRunning<'s>(&'s StateCell);

impl Drop for ScanRunning<'_> {
    fn drop(&mut self) {
        if std::thread::panicking() {
            self.0.lock().scanning = false;
            self.0.changed.notify_all();
        }
    }
}

/// Counts a person's write down however it ends.
struct PersonWriteRunning<'s>(&'s StateCell);

impl Drop for PersonWriteRunning<'_> {
    fn drop(&mut self) {
        let mut state = self.0.lock();
        state.person_writes_running = state.person_writes_running.saturating_sub(1);
        drop(state);
        self.0.changed.notify_all();
    }
}

/// A scan's result: the next baseline, what moved since the last, and the last note it began after.
struct Rescanned {
    next: VaultScan,
    /// Left out below `unseen`.
    changed: Vec<GroupFile>,
    /// The folders this scan or the one before could not list whole.
    unseen: BTreeSet<String>,
    cost: ScanCost,
    noted_before: u64,
}

fn states() -> &'static Mutex<HashMap<PathBuf, Arc<StateCell>>> {
    static STATES: OnceLock<Mutex<HashMap<PathBuf, Arc<StateCell>>>> = OnceLock::new();
    STATES.get_or_init(Default::default)
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| {
            i64::try_from(since.as_millis()).unwrap_or(i64::MAX)
        })
}

fn write_json(path: &Path, value: &impl Serialize) -> Result<(), UndoError> {
    write_durably(path, &serde_json::to_vec(value)?)?;
    Ok(())
}

#[derive(Clone, Copy)]
struct Retention {
    keep_for_ms: i64,
    keep_bytes: u64,
}

pub struct UndoStore {
    dir: PathBuf,
    root: PathBuf,
    retention: Retention,
}

/// `changed` less what a person wrote: a file the person left as the scan found it is not the
/// agent's at all, and one the agent wrote after them goes back to the person's bytes.
fn without_person_writes(
    changed: Vec<GroupFile>,
    person: &BTreeMap<String, NotedWrite>,
) -> Vec<GroupFile> {
    changed
        .into_iter()
        .filter_map(|mut file| {
            let Some(NotedWrite { version, .. }) = person.get(&file.path) else {
                return Some(file);
            };
            file.before = version.as_ref().map(|version| version.hash.clone());
            file.before_mode = version.as_ref().and_then(|version| version.mode);
            (file.before != file.after).then_some(file)
        })
        .collect()
}

/// A file an undo has put back, with what it held before that.
struct Moved<'g> {
    file: &'g GroupFile,
    before: &'g Option<Vec<u8>>,
    held: Option<(FileVersion, Vec<u8>)>,
}

enum StopReason {
    /// Another program changed the file after it was checked.
    Edited(String),
    Failed(UndoError),
}

struct StoppedPutBack {
    reason: StopReason,
    /// Every file this undo had moved holds the turn's bytes again.
    all_returned: bool,
}

/// The paths `scan` knows at `relative` or below it, found in the sorted map without visiting
/// every other path.
fn paths_at(scan: &VaultScan, relative: &str) -> Vec<String> {
    let prefix = format!("{relative}/");
    let mut paths: Vec<String> = scan
        .files
        .range::<str, _>((
            std::ops::Bound::Included(prefix.as_str()),
            std::ops::Bound::Unbounded,
        ))
        .map(|(path, _)| path)
        .take_while(|path| path.starts_with(&prefix))
        .cloned()
        .collect();
    if scan.files.contains_key(relative) {
        paths.push(relative.to_string());
    }
    paths
}

impl UndoStore {
    /// The store of the vault at the canonical `vault_root`, under `stores_root`.
    pub fn new(stores_root: &Path, vault_root: &Path) -> Self {
        Self {
            dir: stores_root.join(vault_index::vault_key(vault_root)),
            root: vault_root.to_path_buf(),
            retention: Retention {
                keep_for_ms: KEEP_RECORDS_FOR_DAYS * DAY_MS,
                keep_bytes: KEEP_COPY_BYTES,
            },
        }
    }

    #[cfg(test)]
    pub(crate) fn with_retention(mut self, keep_for_ms: i64, keep_bytes: u64) -> Self {
        self.retention = Retention {
            keep_for_ms,
            keep_bytes,
        };
        self
    }

    /// Drops what this process holds of the store, as the app's end does: the next use reads the
    /// disk.
    #[cfg(test)]
    pub(crate) fn forget_this_launch(&self) {
        lock(states()).remove(&self.dir);
    }

    /// Deletes the store of a vault taken off the app's folder list. While a turn is open the store
    /// goes when that turn ends, so the turn is not cut off midway. The global lock is never held
    /// while waiting for a vault's lock, so `delete` may take it under one.
    pub fn forget(stores_root: &Path, vault_root: &Path) -> Result<(), UndoError> {
        let store = Self::new(stores_root, vault_root);
        let known = lock(states()).get(&store.dir).cloned();
        if let Some(cell) = known {
            let mut state = cell.lock();
            if state.open.is_some() {
                state.forget_when_closed = true;
                return Ok(());
            }
        }
        store.delete()
    }

    fn delete(&self) -> Result<(), UndoError> {
        lock(states()).remove(&self.dir);
        match fs::remove_dir_all(&self.dir) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.into()),
            _ => Ok(()),
        }
    }

    /// Runs a person's write through the app (`write`) and, while an agent turn is open or a scan
    /// runs, notes what it left in each file it touched: `relative`, and every tracked file below
    /// it for a folder. The group that closes next leaves those files out, so an undo never takes
    /// back the person's own edit.
    ///
    /// No lock is held across the write or the reads after it, so a save never waits for a scan.
    /// A scan instead waits for the saves running when it would start, and is judged only once the
    /// saves that began during it are noted; a note a scan may not have seen outlives that scan.
    pub fn person_write<T, E>(
        &self,
        relative: &str,
        write: impl FnOnce() -> Result<T, E>,
    ) -> Result<T, E> {
        let cell = self.state();
        let noting = {
            let mut state = cell.lock();
            state.person_writes_running += 1;
            let noting = match &state.open {
                Some(open) => !open.writes_through_app,
                None => state.unclosed.is_some() || state.scanning,
            };
            noting.then(|| {
                self.load_scan(&mut state);
                let known = state
                    .scan
                    .as_ref()
                    .map_or_else(Vec::new, |scan| paths_at(scan, relative));
                (known, self.content(&mut state))
            })
        };
        let running = PersonWriteRunning(&cell);
        let written = write();
        if let Some((known, content)) = noting {
            let versions = self.person_versions(relative, known, &content);
            let mut state = cell.lock();
            state.note_seq += 1;
            let seq = state.note_seq;
            for (path, version) in versions {
                state
                    .person_writes
                    .insert(path, NotedWrite { version, seq });
            }
        }
        drop(running);
        written
    }

    /// [`tracks`], and no folder on the way is one the last scan, or a scan of the open turn, could
    /// not list whole: nothing below such a folder is recorded for the turn, so a write there could
    /// not be undone and must ask first. A record that cannot be read answers no.
    pub fn tracks(&self, relative: &str) -> bool {
        if !tracks(&self.root, relative) {
            return false;
        }
        let cell = self.state();
        let mut state = cell.lock();
        self.load_scan(&mut state);
        let mut unseen = state
            .scan
            .as_ref()
            .map_or_default(|scan| scan.unseen.clone());
        let turn = state.open.clone().or_else(|| state.unclosed.clone());
        drop(state);
        if let Some(turn) = turn {
            match self.read_record(&turn.conversation_id) {
                Ok(record) => {
                    unseen.extend(record.map_or_default(|record| record.not_seen_in(turn.turn)));
                }
                Err(_) => return false,
            }
        }
        !below_any(&relative.replace('\\', "/"), &unseen)
    }

    /// What a person's write left in each of `known` (and `relative`, when the scan would copy
    /// it), read with no lock held. A file that cannot be read is left out.
    fn person_versions(
        &self,
        relative: &str,
        mut paths: Vec<String>,
        content: &ContentStore,
    ) -> Vec<(String, Option<PersonVersion>)> {
        if !paths.iter().any(|path| path == relative) && tracks(&self.root, relative) {
            paths.push(relative.to_string());
        }
        let mut versions = Vec::with_capacity(paths.len());
        for path in paths {
            let version = match current_version(&self.root, &path) {
                // The copy lets an undo return to the person's bytes; without it the group is
                // refused as damaged, which still never overwrites their edit.
                Ok(Some((version, bytes))) => {
                    let _ = content.put(&version.hash, &bytes);
                    Some(PersonVersion {
                        hash: version.hash,
                        mode: version.mode,
                    })
                }
                Ok(None) => None,
                Err(_) => continue,
            };
            versions.push((path, version));
        }
        let _ = content.flush();
        versions
    }

    /// Closes every open turn of every vault under `stores_root`: the page that opened them is
    /// gone, so no end will come.
    pub fn end_open_turns(stores_root: &Path) {
        let open: Vec<(PathBuf, Arc<StateCell>)> = lock(states())
            .iter()
            .filter(|(dir, _)| dir.starts_with(stores_root))
            .map(|(dir, state)| (dir.clone(), state.clone()))
            .collect();
        for (dir, cell) in open {
            let mut state = cell.lock();
            let Some(turn) = state.open.take() else {
                continue;
            };
            let Some(root) = Self::recorded_root(&dir) else {
                continue;
            };
            let store = Self {
                retention: Self::new(stores_root, &root).retention,
                dir,
                root,
            };
            let _ = store.finish_locked(&cell, state, turn, false);
        }
    }

    fn recorded_root(dir: &Path) -> Option<PathBuf> {
        fs::read_to_string(dir.join("vault-root"))
            .ok()
            .map(PathBuf::from)
    }

    fn state(&self) -> Arc<StateCell> {
        let cell = lock(states()).entry(self.dir.clone()).or_default().clone();
        // A crash between a temporary file's write and its rename leaves the temporary file.
        cell.swept.call_once(|| {
            sweep_partials(&[
                &self.dir,
                &self.dir.join(CONVERSATIONS_FOLDER),
                &self.dir.join(CONTENT_FOLDER),
            ]);
        });
        cell
    }

    fn content(&self, state: &mut VaultState) -> Arc<ContentStore> {
        state
            .content
            .get_or_insert_with(|| Arc::new(ContentStore::open(self.dir.join(CONTENT_FOLDER))))
            .clone()
    }

    fn record_path(&self, conversation_id: &str) -> PathBuf {
        let mut name = content_hash(conversation_id.as_bytes());
        name.truncate(STORE_KEY_HEX);
        self.dir
            .join(CONVERSATIONS_FOLDER)
            .join(format!("{name}.json"))
    }

    fn read_record(&self, conversation_id: &str) -> Result<Option<ConversationRecord>, UndoError> {
        let text = match fs::read(self.record_path(conversation_id)) {
            Ok(text) => text,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(error.into()),
        };
        let record = match StoredRecord::parse(&text) {
            StoredRecord::Readable(record) => record,
            StoredRecord::Newer => {
                return Err(std::io::Error::other(WrittenByNewerAtlas).into());
            }
            StoredRecord::Damaged(error) => return Err(error.into()),
        };
        Ok((record.conversation_id == conversation_id).then_some(record))
    }

    fn write_record(&self, record: &ConversationRecord) -> Result<(), UndoError> {
        write_json(&self.record_path(&record.conversation_id), record)
    }

    fn load_scan(&self, state: &mut VaultState) {
        if state.scan.is_none() {
            // An unreadable scan only costs a full read of the vault.
            state.scan = Some(Arc::new(self.read_scan().unwrap_or_default()));
        }
    }

    fn read_scan(&self) -> Option<VaultScan> {
        serde_json::from_slice(&fs::read(self.dir.join(SCAN_FILE)).ok()?).ok()
    }

    fn save_scan(&self, state: &VaultState) -> Result<(), UndoError> {
        match &state.scan {
            Some(scan) => write_json(&self.dir.join(SCAN_FILE), &**scan),
            None => Ok(()),
        }
    }

    /// Scans the vault against the last scan, returning the new scan and what moved. The lock is
    /// released while the vault is read and taken again before this returns: the caller judges
    /// the state as it is then, not as it was. `state` keeps its baseline, so a caller that fails
    /// after this keeps the old one.
    fn rescan<'s>(
        &self,
        cell: &'s StateCell,
        guard: Guard<'s>,
    ) -> (Guard<'s>, Result<Rescanned, UndoError>) {
        let mut guard = cell.wait_until(guard, |state| {
            !state.scanning && state.person_writes_running == 0
        });
        self.load_scan(&mut guard);
        let content = self.content(&mut guard);
        let previous = guard.scan.clone().unwrap_or_default();
        let noted_before = guard.note_seq;
        guard.scanning = true;
        drop(guard);
        let running = ScanRunning(cell);
        let scanned = scan(&self.root, &previous, &content).and_then(|scanned| {
            // A record or a scan written next names these copies, so they reach the disk first.
            content.flush()?;
            Ok(scanned)
        });
        let mut guard = cell.wait_until(cell.lock(), |state| state.person_writes_running == 0);
        guard.scanning = false;
        drop(running);
        // Waiters wake once the caller, holding `guard`, has committed or dropped this scan.
        cell.changed.notify_all();
        let rescanned = scanned.map(|(next, cost)| {
            let unseen: BTreeSet<String> = previous.unseen.union(&next.unseen).cloned().collect();
            Rescanned {
                changed: changed_files(&previous, &next, &unseen),
                unseen,
                next,
                cost,
                noted_before,
            }
        });
        (guard, rescanned)
    }

    /// The scan becomes the baseline. A person's write noted after the scan began may be missing
    /// from it, so its note stays for the next group; every earlier note is spent.
    fn commit_scan(state: &mut VaultState, rescanned: Rescanned) {
        let Rescanned {
            next,
            changed,
            noted_before,
            ..
        } = rescanned;
        state.dropped_versions += changed.iter().filter(|file| file.before.is_some()).count();
        state.scan = Some(Arc::new(next));
        state
            .person_writes
            .retain(|_, noted| noted.seq > noted_before);
    }

    /// The snapshot: scans the vault, keeping a copy of every version not yet kept, and opens a
    /// turn of `conversation_id`. An earlier turn of the same conversation that never ended is
    /// closed first, and so is a turn whose last close failed. With `writes_through_app` the
    /// agent's writes arrive through the app's own write commands and are not a person's.
    pub fn begin_turn(
        &self,
        conversation_id: &str,
        writes_through_app: bool,
    ) -> Result<TurnBegun, UndoError> {
        let started = Instant::now();
        if conversation_id.is_empty() || conversation_id.chars().count() > MAX_CONVERSATION_ID_CHARS
        {
            return Err(UndoError::UnknownConversation);
        }
        let cell = self.state();
        let mut state = self.settle_cut_short(&cell, cell.lock());
        // The scan runs with no lock held, so a turn opened or a close failed meanwhile is settled
        // and the vault scanned again; another conversation's turn refuses this one.
        for _ in 0..BEGIN_ATTEMPTS {
            if let Some(open) = state.open.take() {
                if open.conversation_id != conversation_id {
                    state.open = Some(open);
                    return Err(UndoError::TurnOpenElsewhere);
                }
                let (next, finished) = self.finish_locked(&cell, state, open, false);
                state = next;
                finished?;
            }
            let (next, settled) = self.settle_unclosed(&cell, state);
            state = next;
            settled?;
            let (next, rescanned) = self.rescan(&cell, state);
            state = next;
            let rescanned = rescanned?;
            if state.open.is_some() || state.unclosed.is_some() {
                continue;
            }
            let cost = rescanned.cost;
            Self::commit_scan(&mut state, rescanned);
            self.save_scan(&state)?;
            write_durably(
                &self.dir.join("vault-root"),
                self.root.to_string_lossy().as_bytes(),
            )?;
            // A record is written only once a group is: a turn that writes nothing leaves none.
            let turns = self
                .read_record(conversation_id)?
                .map_or(0, |record| record.turns);
            OpenTurnMark {
                conversation_id: conversation_id.to_string(),
                turn: turns + 1,
            }
            .write(&self.dir)?;
            // From here the mark is this launch's own.
            state.looked_for_cut_short = true;
            state.last_turn_id += 1;
            let id = state.last_turn_id;
            state.open = Some(OpenTurn {
                conversation_id: conversation_id.to_string(),
                turn: turns + 1,
                id,
                writes_through_app,
            });
            return Ok(TurnBegun {
                turn_id: id.to_string(),
                cost,
                elapsed_ms: u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX),
                store_bytes: self.content(&mut state).size(),
            });
        }
        Err(UndoError::TurnOpenElsewhere)
    }

    fn open_turn(
        state: &VaultState,
        conversation_id: &str,
        turn_id: &str,
    ) -> Result<OpenTurn, UndoError> {
        state
            .open
            .as_ref()
            .filter(|open| {
                open.conversation_id == conversation_id && open.id.to_string() == turn_id
            })
            .cloned()
            .ok_or(UndoError::NoOpenTurn)
    }

    /// Closes a write group of the open turn: the files that moved since the last scan. With
    /// `join_latest` they join the turn's latest group instead, for a write that began while that
    /// group was being scanned. Returns how many files the group holds.
    pub fn close_group(
        &self,
        conversation_id: &str,
        turn_id: &str,
        join_latest: bool,
    ) -> Result<usize, UndoError> {
        let cell = self.state();
        let state = cell.lock();
        let open = Self::open_turn(&state, conversation_id, turn_id)?;
        let (_state, closed) = self.close_group_locked(&cell, state, &open, join_latest);
        closed
    }

    /// Records what moved since the last scan as a group of `open`. The scan moves only once the
    /// group is on disk: a scan or a record write that fails leaves the baseline where it was, so
    /// the next close finds the same writes again.
    ///
    /// A folder one of the turn's scans could not list whole stays unseen for the rest of the
    /// turn: a later scan that reads it again starts from versions the agent may have written
    /// meanwhile, so recording from them would put a note back half way. The record names it.
    fn close_group_locked<'s>(
        &self,
        cell: &'s StateCell,
        state: Guard<'s>,
        open: &OpenTurn,
        join_latest: bool,
    ) -> (Guard<'s>, Result<usize, UndoError>) {
        let (mut state, rescanned) = self.rescan(cell, state);
        let recorded = rescanned.and_then(|rescanned| {
            let record = self.read_record(&open.conversation_id)?;
            let earlier = record
                .as_ref()
                .map_or_default(|record| record.not_seen_in(open.turn));
            let mut changed =
                without_person_writes(rescanned.changed.clone(), &state.person_writes);
            changed.retain(|file| !below_any(&file.path, &earlier));
            let count = changed.len();
            if count > 0 || !rescanned.unseen.is_subset(&earlier) {
                let mut record =
                    record.unwrap_or_else(|| ConversationRecord::new(&open.conversation_id));
                record.turns = record.turns.max(open.turn);
                record.note_not_seen(open.turn, &rescanned.unseen);
                record.record(open.turn, changed, join_latest, now_ms());
                record.updated_at_ms = now_ms();
                self.write_record(&record)?;
            }
            Self::commit_scan(&mut state, rescanned);
            Ok(count)
        });
        (state, recorded)
    }

    /// Closes `open`'s last group. When that fails the turn is kept as unclosed, with the scan
    /// before its writes, and the error says so; nothing is dropped.
    fn finish_locked<'s>(
        &self,
        cell: &'s StateCell,
        state: Guard<'s>,
        open: OpenTurn,
        join_latest: bool,
    ) -> (Guard<'s>, Result<(), UndoError>) {
        let (mut state, closed) = self.close_group_locked(cell, state, &open, join_latest);
        if let Err(error) = closed {
            state.unclosed = Some(open);
            return (state, Err(error));
        }
        if state
            .unclosed
            .as_ref()
            .is_some_and(|unclosed| unclosed.id == open.id)
        {
            state.unclosed = None;
        }
        let saved = self.save_scan(&state);
        let unmarked = OpenTurnMark::remove(&self.dir);
        (
            state,
            saved.and_then(|()| unmarked.map_err(UndoError::from)),
        )
    }

    /// Once per launch, before anything else is read or scanned: a turn an earlier launch left open
    /// is told in its conversation's record when it wrote files no group lists.
    fn settle_cut_short<'s>(&self, cell: &'s StateCell, mut state: Guard<'s>) -> Guard<'s> {
        if state.looked_for_cut_short {
            return state;
        }
        let Some(mark) = OpenTurnMark::left_in(&self.dir) else {
            state.looked_for_cut_short = true;
            return state;
        };
        let has_baseline = self.read_scan().is_some();
        let (mut state, rescanned) = self.rescan(cell, state);
        // Another caller settled it while the folder was read.
        if state.looked_for_cut_short {
            return state;
        }
        // The mark stays for the next call when the folder cannot be read now, or the record written.
        let told = self.tell_cut_short(&mark, rescanned, has_baseline);
        state.looked_for_cut_short = told.is_ok();
        state
    }

    fn tell_cut_short(
        &self,
        mark: &OpenTurnMark,
        rescanned: Result<Rescanned, UndoError>,
        has_baseline: bool,
    ) -> Result<(), UndoError> {
        let record = self.read_record(&mark.conversation_id)?;
        let mut unread = None;
        let cut_short = match rescanned {
            Ok(Rescanned { next, changed, .. }) if has_baseline => {
                let changed = unlisted_files(record.as_ref(), mark.turn, &changed, &next);
                (!changed.is_empty()).then_some(CutShortTurn { changed })
            }
            // Without the folder as the turn found it, any name would be a guess.
            Ok(_) => Some(CutShortTurn::default()),
            Err(error) => {
                unread = Some(error);
                Some(CutShortTurn::default())
            }
        };
        let mut record = record.unwrap_or_else(|| ConversationRecord::new(&mark.conversation_id));
        // One without names may come from an earlier call that could not read the folder.
        if cut_short.is_some() || record.cut_short == Some(CutShortTurn::default()) {
            record.turns = record.turns.max(mark.turn);
            record.cut_short = cut_short;
            record.updated_at_ms = now_ms();
            self.write_record(&record)?;
        }
        match unread {
            Some(error) => Err(error),
            None => Ok(OpenTurnMark::remove(&self.dir)?),
        }
    }

    /// Records a turn whose last close failed, before anything else scans.
    fn settle_unclosed<'s>(
        &self,
        cell: &'s StateCell,
        state: Guard<'s>,
    ) -> (Guard<'s>, Result<(), UndoError>) {
        match state.unclosed.clone() {
            Some(unclosed) => self.finish_locked(cell, state, unclosed, false),
            None => (state, Ok(())),
        }
    }

    /// Ends the open turn: its last group closes, joining the latest with `join_latest` as
    /// [`Self::close_group`] does, and old conversations and the copies only they named are pruned.
    pub fn end_turn(
        &self,
        conversation_id: &str,
        turn_id: &str,
        join_latest: bool,
    ) -> Result<(), UndoError> {
        let cell = self.state();
        let mut state = cell.lock();
        let open = Self::open_turn(&state, conversation_id, turn_id)?;
        state.open = None;
        let (mut state, finished) = self.finish_locked(&cell, state, open, join_latest);
        // A folder that left the list keeps nothing, recorded or not.
        if state.forget_when_closed {
            return self.delete();
        }
        finished?;
        self.prune(&mut state)
    }

    fn records(&self) -> Records {
        let mut records = Records {
            readable: Vec::new(),
            holds_newer: false,
        };
        let Ok(entries) = fs::read_dir(self.dir.join(CONVERSATIONS_FOLDER)) else {
            return records;
        };
        for path in entries
            .flatten()
            .map(|entry| entry.path())
            .filter(|path| path.extension().is_some_and(|ext| ext == "json"))
        {
            let Ok(bytes) = fs::read(&path) else {
                continue;
            };
            match StoredRecord::parse(&bytes) {
                StoredRecord::Readable(record) => records.readable.push((path, record)),
                StoredRecord::Newer => records.holds_newer = true,
                StoredRecord::Damaged(_) => {}
            }
        }
        records
    }

    /// Keeps the newest record always, then each next-newest while it changed within the kept days
    /// and the copies the kept records name beyond the vault as it stands fit the byte budget. A
    /// newer build's record is never pruned, and while one is here no copy is swept.
    fn prune(&self, state: &mut VaultState) -> Result<(), UndoError> {
        let Records {
            readable: mut records,
            holds_newer,
        } = self.records();
        records.sort_by_key(|(_, record)| std::cmp::Reverse(record.updated_at_ms));
        let content = self.content(state);
        let kept = {
            let standing: HashSet<&str> = state.scan.as_ref().map_or_else(HashSet::new, |scan| {
                scan.files
                    .values()
                    .map(|version| version.hash.as_str())
                    .collect()
            });
            let now = now_ms();
            let mut counted: HashSet<&str> = HashSet::new();
            let mut bytes = 0_u64;
            let mut kept = 0;
            for (index, (_, record)) in records.iter().enumerate() {
                if index > 0
                    && now.saturating_sub(record.updated_at_ms) > self.retention.keep_for_ms
                {
                    break;
                }
                for hash in record.hashes() {
                    if !standing.contains(hash) && counted.insert(hash) {
                        bytes += content.length_of(hash).unwrap_or(0);
                    }
                }
                if index > 0 && bytes > self.retention.keep_bytes {
                    break;
                }
                kept = index + 1;
            }
            kept
        };
        let dropped = records.split_off(kept);
        for (path, _) in &dropped {
            perform(Operation::Remove, path, || fs::remove_file(path))?;
        }
        if holds_newer || (dropped.is_empty() && state.dropped_versions < SWEEP_AFTER_DROPPED) {
            return Ok(());
        }
        let mut keep: HashSet<&str> = records
            .iter()
            .flat_map(|(_, record)| record.hashes())
            .collect();
        if let Some(scan) = &state.scan {
            keep.extend(scan.files.values().map(|version| version.hash.as_str()));
        }
        content.sweep(&keep)?;
        state.dropped_versions = 0;
        Ok(())
    }

    fn changes_locked(
        &self,
        state: &mut VaultState,
        record: &ConversationRecord,
    ) -> Result<ConversationChanges, UndoError> {
        self.load_scan(state);
        let mut groups = Vec::with_capacity(record.groups.len());
        for (index, group) in record.groups.iter().enumerate() {
            let undone = group.undone_at_ms.is_some();
            let mut files = Vec::with_capacity(group.files.len());
            for file in &group.files {
                files.push(ChangedFile {
                    path: file.path.clone(),
                    change: match (&file.before, &file.after) {
                        (None, _) => FileChange::Created,
                        (_, None) => FileChange::Deleted,
                        _ => FileChange::Modified,
                    },
                    held_back: if undone {
                        None
                    } else {
                        held_back(&self.root, state.scan.as_deref(), record, index, file)?
                    },
                });
            }
            groups.push(ChangedGroup {
                id: group.id.clone(),
                turn: group.turn,
                undone,
                undo_unfinished: group.is_half_undone(),
                files,
            });
        }
        Ok(ConversationChanges {
            conversation_id: record.conversation_id.clone(),
            groups,
            unrecorded: state
                .unclosed
                .as_ref()
                .is_some_and(|unclosed| unclosed.conversation_id == record.conversation_id),
            cut_short: record.cut_short.clone(),
            not_seen: record.not_seen.clone(),
        })
    }

    /// What `conversation_id`'s turns changed, with each file's standing now.
    pub fn changes(&self, conversation_id: &str) -> Result<ConversationChanges, UndoError> {
        let cell = self.state();
        let mut state = self.settle_cut_short(&cell, cell.lock());
        let record = self
            .read_record(conversation_id)?
            .unwrap_or_else(|| ConversationRecord::new(conversation_id));
        self.changes_locked(&mut state, &record)
    }

    /// Puts back the group `group_id` of `conversation_id`, or with `None` every group still
    /// standing, newest first. A group is put back whole or refused whole: refused when any of its
    /// files no longer holds the bytes the turn left. Logs the store never copied (the audit and
    /// activity files) are never touched.
    pub fn undo(
        &self,
        conversation_id: &str,
        group_id: Option<&str>,
        writer: &dyn VaultWriter,
    ) -> Result<UndoOutcome, UndoError> {
        let cell = self.state();
        let state = self.settle_cut_short(&cell, cell.lock());
        if state.open.is_some() {
            return Err(UndoError::TurnRunning);
        }
        // A failed last close is recorded first, or its writes would be put back by no group.
        let (mut state, settled) = self.settle_unclosed(&cell, state);
        settled?;
        // The settling scan ran with no lock held; a turn may have opened meanwhile.
        if state.open.is_some() {
            return Err(UndoError::TurnRunning);
        }
        let mut record = self
            .read_record(conversation_id)?
            .ok_or(UndoError::UnknownConversation)?;
        let targets: Vec<usize> = match group_id {
            Some(id) => vec![
                record
                    .groups
                    .iter()
                    .position(|group| group.id == id)
                    .ok_or(UndoError::UnknownGroup)?,
            ],
            None => (0..record.groups.len()).rev().collect(),
        };
        self.load_scan(&mut state);
        let content = self.content(&mut state);
        let mut restored = Vec::new();
        let mut refused = Vec::new();
        let mut stopped = None;
        for index in targets {
            let Some(id) = record
                .groups
                .get(index)
                .filter(|group| group.undone_at_ms.is_none())
                .map(|group| group.id.clone())
            else {
                continue;
            };
            match self.undo_group(&state, &mut record, index, &content, writer) {
                Ok(files) if files.is_empty() => restored.push(id),
                Ok(files) => refused.push(RefusedGroup { id, files }),
                Err(error) => {
                    stopped = Some(error);
                    break;
                }
            }
        }
        record.updated_at_ms = now_ms();
        // Written when an undo stopped too: the groups already back are undone, whatever came after.
        let written = self.write_record(&record);
        if let Some(error) = stopped.or_else(|| written.err()) {
            let some_files_moved =
                !restored.is_empty() || record.groups.iter().any(WriteGroup::is_half_undone);
            return Err(if some_files_moved {
                UndoError::Partway(Box::new(error))
            } else {
                error
            });
        }
        let changes = self.changes_locked(&mut state, &record)?;
        Ok(UndoOutcome {
            restored,
            refused,
            changes,
        })
    }

    /// Puts back the group at `index` whole, or names the files that hold it back, which leave it as
    /// it stands. The record says the undo began before the first file moves, so an undo cut short (the
    /// app closed, the power went) is finished by the next press instead of being refused as edited.
    fn undo_group(
        &self,
        state: &VaultState,
        record: &mut ConversationRecord,
        index: usize,
        content: &ContentStore,
        writer: &dyn VaultWriter,
    ) -> Result<Vec<RefusedFile>, UndoError> {
        let Some(group) = record.groups.get(index).cloned() else {
            return Err(UndoError::UnknownGroup);
        };
        let mut refused = Vec::new();
        for file in &group.files {
            if let Some(reason) = held_back(&self.root, state.scan.as_deref(), record, index, file)?
            {
                refused.push(RefusedFile {
                    path: file.path.clone(),
                    reason,
                });
            }
        }
        if !refused.is_empty() {
            return Ok(refused);
        }
        // Every copy is read before any file moves, so a damaged one refuses the group untouched.
        let befores = group
            .files
            .iter()
            .map(|file| {
                file.before
                    .as_deref()
                    .map(|hash| content.get(hash))
                    .transpose()
            })
            .collect::<Result<Vec<_>, _>>()?;
        let mark = |record: &mut ConversationRecord, began: Option<i64>, undone: Option<i64>| {
            if let Some(group) = record.groups.get_mut(index) {
                group.undo_began_at_ms = began;
                group.undone_at_ms = undone;
            }
        };
        if !group.is_half_undone() {
            mark(record, Some(now_ms()), None);
            if let Err(error) = self.write_record(record) {
                mark(record, None, None);
                return Err(error);
            }
        }
        match self.put_back(&group, &befores, writer) {
            Ok(()) => {
                mark(record, None, Some(now_ms()));
                Ok(Vec::new())
            }
            Err(stopped) => {
                if stopped.all_returned && !group.is_half_undone() {
                    mark(record, None, None);
                }
                match stopped.reason {
                    StopReason::Edited(path) if stopped.all_returned => Ok(vec![RefusedFile {
                        path,
                        reason: HeldBack::Edited,
                    }]),
                    StopReason::Edited(path) => Err(UndoError::FileKeptChanging(path)),
                    StopReason::Failed(error) => Err(error),
                }
            }
        }
    }

    /// Writes every file of `group` back to its `before`: the files that come back first and those
    /// the turn created last, so a rename cut short leaves the person's text under one name at least.
    /// Each file is read again right before it moves and the writer is told what it replaces, so a
    /// save another program made since is kept. A file that cannot be written returns the files
    /// already moved to the bytes the turn left.
    fn put_back(
        &self,
        group: &WriteGroup,
        befores: &[Option<Vec<u8>>],
        writer: &dyn VaultWriter,
    ) -> Result<(), StoppedPutBack> {
        let files = || group.files.iter().zip(befores);
        let ordered = files()
            .filter(|(_, before)| before.is_some())
            .chain(files().filter(|(_, before)| before.is_none()));
        let mut moved: Vec<Moved<'_>> = Vec::new();
        for (file, before) in ordered {
            let reason = match current_version(&self.root, &file.path) {
                Ok(held) => {
                    let hash = held.as_ref().map(|(version, _)| &version.hash);
                    if group.is_half_undone() && hash == file.before.as_ref() {
                        continue;
                    }
                    if hash == file.after.as_ref() {
                        let bytes = held.as_ref().map(|(_, bytes)| bytes.as_slice());
                        let result = match before {
                            Some(before) => {
                                writer.write(&file.path, before, file.before_mode, bytes)
                            }
                            None => bytes.map_or(Ok(()), |bytes| writer.remove(&file.path, bytes)),
                        };
                        let moving = Moved { file, before, held };
                        match result {
                            Ok(()) => {
                                moved.push(moving);
                                continue;
                            }
                            Err(message) if self.holds(&file.path, file.after.as_ref()) => {
                                StopReason::Failed(UndoError::Write {
                                    path: file.path.clone(),
                                    message,
                                })
                            }
                            Err(_) if self.holds(&file.path, file.before.as_ref()) => {
                                moved.push(moving);
                                continue;
                            }
                            Err(_) => StopReason::Edited(file.path.clone()),
                        }
                    } else {
                        StopReason::Edited(file.path.clone())
                    }
                }
                Err(UndoError::FileKeptChanging(path) | UndoError::FileTooLarge(path)) => {
                    StopReason::Edited(path)
                }
                Err(error) => StopReason::Failed(error),
            };
            let returned = moved
                .iter()
                .rev()
                .filter(|moved| self.return_to_the_turn(moved, writer))
                .count();
            return Err(StoppedPutBack {
                reason,
                all_returned: returned == moved.len(),
            });
        }
        Ok(())
    }

    /// Gives a file an undo had moved the bytes the turn left again. One changed since is left alone.
    fn return_to_the_turn(&self, moved: &Moved<'_>, writer: &dyn VaultWriter) -> bool {
        let path = &moved.file.path;
        if !self.holds(path, moved.file.before.as_ref()) {
            return false;
        }
        match &moved.held {
            Some((version, bytes)) => writer
                .write(path, bytes, version.mode, moved.before.as_deref())
                .is_ok(),
            None => (moved.before.as_deref())
                .is_none_or(|restored| writer.remove(path, restored).is_ok()),
        }
    }

    /// Whether the file at `path` holds the bytes named `hash` now, `None` meaning it is absent.
    fn holds(&self, path: &str, hash: Option<&String>) -> bool {
        current_hash(&self.root, path, None).is_ok_and(|held| held.as_ref() == hash)
    }
}

#[cfg(test)]
mod newer_record_tests {
    use super::*;

    const NEWER_RECORD: &[u8] =
        include_bytes!("../../../tests/fixtures/format-plus-one/agent-undo/conversation.json");
    const NEWER_TURN_TEXT: &str = "written in a newer Atlas turn\n";

    fn agent_turn(store: &UndoStore, vault: &Path, conversation: &str, path: &str, text: &str) {
        let turn = store.begin_turn(conversation, false).unwrap().turn_id;
        fs::write(vault.join(path), text).unwrap();
        store.end_turn(conversation, &turn, false).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(5));
    }

    #[test]
    fn a_newer_undo_record_is_kept_as_it_is() {
        let vault_dir = tempfile::tempdir().unwrap();
        let stores = tempfile::tempdir().unwrap();
        let vault = fs::canonicalize(vault_dir.path()).unwrap();
        fs::write(vault.join("a.md"), "start\n").unwrap();
        let store = UndoStore::new(stores.path(), &vault).with_retention(0, u64::MAX);
        agent_turn(&store, &vault, "older", "c.md", "c\n");
        agent_turn(&store, &vault, "newer", "a.md", NEWER_TURN_TEXT);
        let newer = store.record_path("newer");
        fs::write(&newer, NEWER_RECORD).unwrap();
        agent_turn(&store, &vault, "middle", "e.md", "e\n");
        fs::write(vault.join("a.md"), "a person's text\n").unwrap();
        agent_turn(&store, &vault, "latest", "d.md", "d\n");

        assert_eq!(fs::read(&newer).unwrap(), NEWER_RECORD);
        let content = ContentStore::open(store.dir.join(CONTENT_FOLDER));
        for kept in ["start\n", NEWER_TURN_TEXT] {
            assert!(
                content.keeps(&content_hash(kept.as_bytes())),
                "the copy the newer record names is kept: {kept:?}"
            );
        }
        assert!(matches!(
            store.changes("newer"),
            Err(UndoError::Io(error)) if error.to_string().contains("newer Atlas")
        ));
        assert_eq!(fs::read(&newer).unwrap(), NEWER_RECORD);
    }
}
