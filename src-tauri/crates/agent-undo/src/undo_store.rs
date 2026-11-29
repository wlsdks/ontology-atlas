//! One vault's undo store, in the app's data folder and never in the vault: the last scan of the
//! vault, the content copies it names, and one record per conversation of the write groups its
//! turns made.
//!
//! A turn begins with a scan, which is the snapshot. Each group closes with another scan, and the
//! files whose hash moved since the scan before are that group. One turn is open per vault at a
//! time, so the writes of two conversations are never told apart by guesswork: a second turn is
//! refused and runs asking for each write.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use serde::Serialize;

use crate::content_store::{content_hash, ContentStore};
use crate::conversation_record::{changed_files, ConversationRecord, GroupFile, WriteGroup};
use crate::undo_error::UndoError;
use crate::vault_scan::{current_hash, scan, ScanCost, VaultScan};
use crate::vault_writer::VaultWriter;

/// Conversations kept per vault. The panel offers undo for the conversation in front of the
/// person and for a conversation resumed from its history, which reaches back days, not months;
/// past this the oldest record goes, and with it every copy only it named.
pub const KEPT_CONVERSATIONS: usize = 20;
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

struct OpenTurn {
    conversation_id: String,
    turn: u32,
}

#[derive(Default)]
struct VaultState {
    /// The vault as the last scan found it; loaded from disk on first use.
    scan: Option<VaultScan>,
    open: Option<OpenTurn>,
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

pub struct UndoStore {
    dir: PathBuf,
    root: PathBuf,
}

impl UndoStore {
    /// The store of the vault at the canonical `vault_root`, under `stores_root`.
    pub fn new(stores_root: &Path, vault_root: &Path) -> Self {
        Self {
            dir: stores_root.join(vault_index::vault_key(vault_root)),
            root: vault_root.to_path_buf(),
        }
    }

    /// Deletes the store of a vault taken off the app's folder list.
    pub fn forget(stores_root: &Path, vault_root: &Path) -> Result<(), UndoError> {
        let store = Self::new(stores_root, vault_root);
        lock(states()).remove(&store.dir);
        match fs::remove_dir_all(&store.dir) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.into()),
            _ => Ok(()),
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
            let store = Self { dir, root };
            let _ = store.close_group_locked(&mut state, &turn, false);
            let _ = store.save_scan(&state);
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

    /// Rescans the vault into `state`, returning what moved since the last scan.
    fn rescan(&self, state: &mut VaultState) -> Result<(Vec<GroupFile>, ScanCost), UndoError> {
        self.load_scan(state);
        let previous = state.scan.take().unwrap_or_default();
        let content = self.content(state);
        let (next, cost) = match scan(&self.root, &previous, &content) {
            Ok(scanned) => scanned,
            Err(error) => {
                state.scan = Some(previous);
                return Err(error);
            }
        };
        let changed = changed_files(&previous, &next);
        state.dropped_versions += changed.iter().filter(|file| file.before.is_some()).count();
        state.scan = Some(next);
        Ok((changed, cost))
    }

    /// The snapshot: scans the vault, keeping a copy of every version not yet kept, and opens a
    /// turn of `conversation_id`. An earlier turn of the same conversation that never ended is
    /// closed first.
    pub fn begin_turn(&self, conversation_id: &str) -> Result<TurnBegun, UndoError> {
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
            self.close_group_locked(&mut state, &open, false)?;
        }
        let (_, cost) = self.rescan(&mut state)?;
        self.save_scan(&state)?;
        fs::write(
            self.dir.join("vault-root"),
            self.root.to_string_lossy().as_bytes(),
        )?;
        let mut record = self
            .read_record(conversation_id)?
            .unwrap_or_else(|| ConversationRecord::new(conversation_id));
        record.turns += 1;
        record.updated_at_ms = now_ms();
        self.write_record(&record)?;
        state.open = Some(OpenTurn {
            conversation_id: conversation_id.to_string(),
            turn: record.turns,
        });
        Ok(TurnBegun {
            turn_id: record.turns.to_string(),
            cost,
            elapsed_ms: u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX),
            store_bytes: self.content(&mut state).size(),
        })
    }

    fn open_turn<'a>(
        state: &'a VaultState,
        conversation_id: &str,
        turn_id: &str,
    ) -> Result<&'a OpenTurn, UndoError> {
        state
            .open
            .as_ref()
            .filter(|open| {
                open.conversation_id == conversation_id && open.turn.to_string() == turn_id
            })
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
        let open = OpenTurn {
            conversation_id: open.conversation_id.clone(),
            turn: open.turn,
        };
        self.close_group_locked(&mut state, &open, join_latest)
    }

    fn close_group_locked(
        &self,
        state: &mut VaultState,
        open: &OpenTurn,
        join_latest: bool,
    ) -> Result<usize, UndoError> {
        let (changed, _) = self.rescan(state)?;
        let count = changed.len();
        if count == 0 {
            return Ok(0);
        }
        let mut record = self
            .read_record(&open.conversation_id)?
            .unwrap_or_else(|| ConversationRecord::new(&open.conversation_id));
        record.record(open.turn, changed, join_latest, now_ms());
        record.updated_at_ms = now_ms();
        self.write_record(&record)?;
        Ok(count)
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
        let open = OpenTurn {
            conversation_id: open.conversation_id.clone(),
            turn: open.turn,
        };
        let closed = self.close_group_locked(&mut state, &open, join_latest);
        state.open = None;
        closed?;
        self.save_scan(&state)?;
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

    fn prune(&self, state: &mut VaultState) -> Result<(), UndoError> {
        let mut records = self.records();
        records.sort_by_key(|(_, record)| std::cmp::Reverse(record.updated_at_ms));
        let dropped = records.split_off(records.len().min(KEPT_CONVERSATIONS));
        for (path, _) in &dropped {
            fs::remove_file(path)?;
        }
        if dropped.is_empty() && state.dropped_versions < SWEEP_AFTER_DROPPED {
            return Ok(());
        }
        let content = self.content(state);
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

    fn file_state(&self, state: &VaultState, file: &GroupFile) -> Result<bool, UndoError> {
        let known = state
            .scan
            .as_ref()
            .and_then(|scan| scan.files.get(&file.path));
        Ok(current_hash(&self.root, &file.path, known)? != file.after)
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
                Some(bytes) => writer.write(&file.path, &bytes),
                None => writer.remove(&file.path),
            };
            if let Err(message) = result {
                for done in written.iter().rev() {
                    let _ = match done.after.as_deref().map(|hash| content.get(hash)) {
                        Some(Ok(bytes)) => writer.write(&done.path, &bytes),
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
