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

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use serde::Serialize;

use crate::content_store::{content_hash, ContentStore};
use crate::conversation_record::{changed_files, ConversationRecord, GroupFile, WriteGroup};
use crate::undo_error::UndoError;
use crate::vault_scan::{current_hash, current_version, scan, tracks, ScanCost, VaultScan};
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
    /// The file no longer holds the bytes the turn left, so its group is not put back.
    pub edited_since: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangedGroup {
    pub id: String,
    pub turn: u32,
    pub undone: bool,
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
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RefusedGroup {
    pub id: String,
    /// The files changed since the turn left them.
    pub edited: Vec<String>,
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

#[derive(Default)]
struct VaultState {
    /// The vault as the last scan found it; loaded from disk on first use.
    scan: Option<VaultScan>,
    open: Option<OpenTurn>,
    /// A turn whose last close failed. The scan is still the one before its writes, so the next
    /// close that succeeds records them under it.
    unclosed: Option<OpenTurn>,
    /// Files a person wrote through the app since the last scan, while a turn was open.
    person_writes: BTreeMap<String, Option<PersonVersion>>,
    /// The folder left the app's list while a turn was open; the store goes when the turn ends.
    forget_when_closed: bool,
    last_turn_id: u64,
    dropped_versions: usize,
    /// Opened on first use: its index is read once per launch, not once per call.
    content: Option<Arc<ContentStore>>,
}

fn states() -> &'static Mutex<HashMap<PathBuf, Arc<Mutex<VaultState>>>> {
    static STATES: OnceLock<Mutex<HashMap<PathBuf, Arc<Mutex<VaultState>>>>> = OnceLock::new();
    STATES.get_or_init(Default::default)
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| {
            i64::try_from(since.as_millis()).unwrap_or(i64::MAX)
        })
}

fn write_json(path: &Path, value: &impl Serialize) -> Result<(), UndoError> {
    let Some(folder) = path.parent() else {
        return Err(UndoError::Io(std::io::Error::other(
            "a record has no folder",
        )));
    };
    fs::create_dir_all(folder)?;
    let partial = path.with_extension(format!("partial-{}", std::process::id()));
    fs::write(&partial, serde_json::to_vec(value)?)?;
    fs::rename(&partial, path)?;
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
    person: &BTreeMap<String, Option<PersonVersion>>,
) -> Vec<GroupFile> {
    changed
        .into_iter()
        .filter_map(|mut file| {
            let Some(version) = person.get(&file.path) else {
                return Some(file);
            };
            file.before = version.as_ref().map(|version| version.hash.clone());
            file.before_mode = version.as_ref().and_then(|version| version.mode);
            (file.before != file.after).then_some(file)
        })
        .collect()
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

    /// Deletes the store of a vault taken off the app's folder list. While a turn is open the store
    /// goes when that turn ends, so the turn is not cut off midway. The global lock is never held
    /// while waiting for a vault's lock, so `delete` may take it under one.
    pub fn forget(stores_root: &Path, vault_root: &Path) -> Result<(), UndoError> {
        let store = Self::new(stores_root, vault_root);
        let known = lock(states()).get(&store.dir).cloned();
        if let Some(state) = known {
            let mut state = lock(&state);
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

    /// Runs a person's write through the app (`write`) and, while an agent turn is open, notes
    /// what it left in each file it touched: `relative`, and every tracked file below it for a
    /// folder. The group that closes next leaves those files out, so an undo never takes back the
    /// person's own edit. A scan never runs between the write and the note.
    pub fn person_write<T, E>(
        &self,
        relative: &str,
        write: impl FnOnce() -> Result<T, E>,
    ) -> Result<T, E> {
        let state = self.state();
        let mut state = lock(&state);
        let noting = match &state.open {
            Some(open) => !open.writes_through_app,
            None => state.unclosed.is_some(),
        };
        let written = write();
        if noting {
            self.note_person_write(&mut state, relative);
        }
        written
    }

    fn note_person_write(&self, state: &mut VaultState, relative: &str) {
        self.load_scan(state);
        let prefix = format!("{relative}/");
        let mut paths: Vec<String> = state.scan.as_ref().map_or_else(Vec::new, |scan| {
            scan.files
                .keys()
                .filter(|path| *path == relative || path.starts_with(&prefix))
                .cloned()
                .collect()
        });
        if !paths.iter().any(|path| path == relative) && tracks(&self.root, relative) {
            paths.push(relative.to_string());
        }
        let content = self.content(state);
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
            state.person_writes.insert(path, version);
        }
    }

    /// Closes every open turn of every vault under `stores_root`: the page that opened them is
    /// gone, so no end will come.
    pub fn end_open_turns(stores_root: &Path) {
        let open: Vec<(PathBuf, Arc<Mutex<VaultState>>)> = lock(states())
            .iter()
            .filter(|(dir, _)| dir.starts_with(stores_root))
            .map(|(dir, state)| (dir.clone(), state.clone()))
            .collect();
        for (dir, state) in open {
            let mut state = lock(&state);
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
            let _ = store.finish_locked(&mut state, turn, false);
        }
    }

    fn recorded_root(dir: &Path) -> Option<PathBuf> {
        fs::read_to_string(dir.join("vault-root"))
            .ok()
            .map(PathBuf::from)
    }

    fn state(&self) -> Arc<Mutex<VaultState>> {
        lock(states()).entry(self.dir.clone()).or_default().clone()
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
        let record: ConversationRecord = serde_json::from_slice(&text)?;
        Ok((record.conversation_id == conversation_id).then_some(record))
    }

    fn write_record(&self, record: &ConversationRecord) -> Result<(), UndoError> {
        write_json(&self.record_path(&record.conversation_id), record)
    }

    fn load_scan(&self, state: &mut VaultState) {
        if state.scan.is_none() {
            // An unreadable scan only costs a full read of the vault.
            let known = fs::read(self.dir.join(SCAN_FILE))
                .ok()
                .and_then(|text| serde_json::from_slice(&text).ok());
            state.scan = Some(known.unwrap_or_default());
        }
    }

    fn save_scan(&self, state: &VaultState) -> Result<(), UndoError> {
        match &state.scan {
            Some(scan) => write_json(&self.dir.join(SCAN_FILE), scan),
            None => Ok(()),
        }
    }

    /// Scans the vault against the last scan, returning the new scan and what moved. `state` is
    /// not changed, so a caller that fails after this keeps the old baseline.
    fn rescan(
        &self,
        state: &mut VaultState,
    ) -> Result<(VaultScan, Vec<GroupFile>, ScanCost), UndoError> {
        self.load_scan(state);
        let content = self.content(state);
        let empty = VaultScan::default();
        let previous = state.scan.as_ref().unwrap_or(&empty);
        let (next, cost) = scan(&self.root, previous, &content)?;
        let changed = changed_files(previous, &next);
        Ok((next, changed, cost))
    }

    fn commit_scan(state: &mut VaultState, next: VaultScan, changed: &[GroupFile]) {
        state.dropped_versions += changed.iter().filter(|file| file.before.is_some()).count();
        state.scan = Some(next);
        state.person_writes.clear();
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
        let state = self.state();
        let mut state = lock(&state);
        if let Some(open) = state.open.take() {
            if open.conversation_id != conversation_id {
                state.open = Some(open);
                return Err(UndoError::TurnOpenElsewhere);
            }
            self.finish_locked(&mut state, open, false)?;
        }
        self.settle_unclosed(&mut state)?;
        let (next, changed, cost) = self.rescan(&mut state)?;
        Self::commit_scan(&mut state, next, &changed);
        self.save_scan(&state)?;
        fs::write(
            self.dir.join("vault-root"),
            self.root.to_string_lossy().as_bytes(),
        )?;
        // A record is written only once a group is: a turn that writes nothing leaves none.
        let turns = self
            .read_record(conversation_id)?
            .map_or(0, |record| record.turns);
        state.last_turn_id += 1;
        let id = state.last_turn_id;
        state.open = Some(OpenTurn {
            conversation_id: conversation_id.to_string(),
            turn: turns + 1,
            id,
            writes_through_app,
        });
        Ok(TurnBegun {
            turn_id: id.to_string(),
            cost,
            elapsed_ms: u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX),
            store_bytes: self.content(&mut state).size(),
        })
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
        let state = self.state();
        let mut state = lock(&state);
        let open = Self::open_turn(&state, conversation_id, turn_id)?;
        self.close_group_locked(&mut state, &open, join_latest)
    }

    /// Records what moved since the last scan as a group of `open`. The scan moves only once the
    /// group is on disk: a scan or a record write that fails leaves the baseline where it was, so
    /// the next close finds the same writes again.
    fn close_group_locked(
        &self,
        state: &mut VaultState,
        open: &OpenTurn,
        join_latest: bool,
    ) -> Result<usize, UndoError> {
        let (next, moved, _) = self.rescan(state)?;
        let changed = without_person_writes(moved.clone(), &state.person_writes);
        let count = changed.len();
        if count > 0 {
            let mut record = self
                .read_record(&open.conversation_id)?
                .unwrap_or_else(|| ConversationRecord::new(&open.conversation_id));
            record.turns = record.turns.max(open.turn);
            record.record(open.turn, changed, join_latest, now_ms());
            record.updated_at_ms = now_ms();
            self.write_record(&record)?;
        }
        Self::commit_scan(state, next, &moved);
        Ok(count)
    }

    /// Closes `open`'s last group. When that fails the turn is kept as unclosed, with the scan
    /// before its writes, and the error says so; nothing is dropped.
    fn finish_locked(
        &self,
        state: &mut VaultState,
        open: OpenTurn,
        join_latest: bool,
    ) -> Result<(), UndoError> {
        if let Err(error) = self.close_group_locked(state, &open, join_latest) {
            state.unclosed = Some(open);
            return Err(error);
        }
        if state
            .unclosed
            .as_ref()
            .is_some_and(|unclosed| unclosed.id == open.id)
        {
            state.unclosed = None;
        }
        self.save_scan(state)
    }

    /// Records a turn whose last close failed, before anything else scans.
    fn settle_unclosed(&self, state: &mut VaultState) -> Result<(), UndoError> {
        match state.unclosed.clone() {
            Some(unclosed) => self.finish_locked(state, unclosed, false),
            None => Ok(()),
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
        let state = self.state();
        let mut state = lock(&state);
        let open = Self::open_turn(&state, conversation_id, turn_id)?;
        state.open = None;
        let finished = self.finish_locked(&mut state, open, join_latest);
        // A folder that left the list keeps nothing, recorded or not.
        if state.forget_when_closed {
            return self.delete();
        }
        finished?;
        self.prune(&mut state)
    }

    fn records(&self) -> Vec<(PathBuf, ConversationRecord)> {
        let Ok(entries) = fs::read_dir(self.dir.join(CONVERSATIONS_FOLDER)) else {
            return Vec::new();
        };
        entries
            .flatten()
            .filter(|entry| entry.path().extension().is_some_and(|ext| ext == "json"))
            .filter_map(|entry| {
                let record = serde_json::from_slice(&fs::read(entry.path()).ok()?).ok()?;
                Some((entry.path(), record))
            })
            .collect()
    }

    /// Keeps the newest record always, then each next-newest while it changed within the kept days
    /// and the copies the kept records name beyond the vault as it stands fit the byte budget.
    fn prune(&self, state: &mut VaultState) -> Result<(), UndoError> {
        let mut records = self.records();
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
            fs::remove_file(path)?;
        }
        if dropped.is_empty() && state.dropped_versions < SWEEP_AFTER_DROPPED {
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

    /// Whether the file no longer holds the bytes the turn left. One that keeps changing while it
    /// is read is someone's edit in progress, so it counts as edited.
    fn file_state(&self, state: &VaultState, file: &GroupFile) -> Result<bool, UndoError> {
        let known = state
            .scan
            .as_ref()
            .and_then(|scan| scan.files.get(&file.path));
        match current_hash(&self.root, &file.path, known) {
            Ok(hash) => Ok(hash != file.after),
            Err(UndoError::FileKeptChanging(_)) => Ok(true),
            Err(error) => Err(error),
        }
    }

    fn changes_locked(
        &self,
        state: &mut VaultState,
        record: &ConversationRecord,
    ) -> Result<ConversationChanges, UndoError> {
        self.load_scan(state);
        let mut groups = Vec::with_capacity(record.groups.len());
        for group in &record.groups {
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
                    edited_since: !undone && self.file_state(state, file)?,
                });
            }
            groups.push(ChangedGroup {
                id: group.id.clone(),
                turn: group.turn,
                undone,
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
        })
    }

    /// What `conversation_id`'s turns changed, with each file's standing now.
    pub fn changes(&self, conversation_id: &str) -> Result<ConversationChanges, UndoError> {
        let state = self.state();
        let mut state = lock(&state);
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
        let state = self.state();
        let mut state = lock(&state);
        if state.open.is_some() {
            return Err(UndoError::TurnRunning);
        }
        // A failed last close is recorded first, or its writes would be put back by no group.
        self.settle_unclosed(&mut state)?;
        let mut record = self
            .read_record(conversation_id)?
            .ok_or(UndoError::UnknownConversation)?;
        let targets: Vec<usize> = match group_id {
            Some(id) => vec![record
                .groups
                .iter()
                .position(|group| group.id == id)
                .ok_or(UndoError::UnknownGroup)?],
            None => (0..record.groups.len()).rev().collect(),
        };
        self.load_scan(&mut state);
        let content = self.content(&mut state);
        let mut restored = Vec::new();
        let mut refused = Vec::new();
        for index in targets {
            let Some(group) = record.groups.get(index) else {
                continue;
            };
            if group.undone_at_ms.is_some() {
                continue;
            }
            let mut edited = Vec::new();
            for file in &group.files {
                if self.file_state(&state, file)? {
                    edited.push(file.path.clone());
                }
            }
            if !edited.is_empty() {
                refused.push(RefusedGroup {
                    id: group.id.clone(),
                    edited,
                });
                continue;
            }
            Self::put_back(group, &content, writer)?;
            restored.push(group.id.clone());
            if let Some(group) = record.groups.get_mut(index) {
                group.undone_at_ms = Some(now_ms());
            }
        }
        record.updated_at_ms = now_ms();
        self.write_record(&record)?;
        let changes = self.changes_locked(&mut state, &record)?;
        Ok(UndoOutcome {
            restored,
            refused,
            changes,
        })
    }

    /// Writes every file of `group` back to its `before`. Every copy is read first, so a damaged
    /// one refuses the group before any file changes; a write that fails returns the files already
    /// written to the bytes the turn left.
    fn put_back(
        group: &WriteGroup,
        content: &ContentStore,
        writer: &dyn VaultWriter,
    ) -> Result<(), UndoError> {
        let mut befores = Vec::with_capacity(group.files.len());
        for file in &group.files {
            befores.push(
                file.before
                    .as_deref()
                    .map(|hash| content.get(hash))
                    .transpose()?,
            );
        }
        let mut written: Vec<&GroupFile> = Vec::new();
        for (file, before) in group.files.iter().zip(befores) {
            let result = match before {
                Some(bytes) => writer.write(&file.path, &bytes, file.before_mode),
                None => writer.remove(&file.path),
            };
            if let Err(message) = result {
                for done in written.iter().rev() {
                    let _ = match done.after.as_deref().map(|hash| content.get(hash)) {
                        Some(Ok(bytes)) => writer.write(&done.path, &bytes, None),
                        Some(Err(_)) => Ok(()),
                        None => writer.remove(&done.path),
                    };
                }
                return Err(UndoError::Write {
                    path: file.path.clone(),
                    message,
                });
            }
            written.push(file);
        }
        Ok(())
    }
}
