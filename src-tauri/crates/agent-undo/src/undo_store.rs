//! One vault's undo store, in the app's data folder and never in the vault: the last scan of the
//! vault, the content copies it names, and one record per conversation of the write groups its
//! turns made.
//!
//! A turn begins with a scan, which is the snapshot. Each group closes with another scan, and the
//! files whose hash moved since the scan before are that group, less what a person wrote through
//! the app meanwhile. One turn is open per vault at a time, so the writes of two conversations are
//! never told apart by guesswork: a second turn is refused and runs asking for each write.
//!
//! A writer the app does not see (a sync client, `git pull`, another editor) is told apart by what stands in
//! the file: a change is the turn's where its texts are what a tool said it replaced and left
//! ([`crate::ToldTurn`]). No report holds what a command changed, so nobody can tell whose that is. The
//! writes of an agent whose calls are not told of are told apart by the time of its tools alone.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Instant, SystemTime};

use confined_files::StoredRecord;
use serde::Serialize;
use vault_index::Volume;

use crate::agent_window::AgentWindow;
use crate::content_store::{ContentStore, content_hash};
use crate::conversation_record::{ConversationRecord, GroupFile, changed_files};
use crate::cut_short_turn::{CutShortTurn, MarkedStamp, OpenTurnMark, unlisted_files};
use crate::durable_write::{sweep_partials, write_durably};
use crate::undo_error::UndoError;
use crate::vault_scan::{Scanned, VaultScan, below_any, current_version, scan, tracks};

mod answers;
mod changes;
mod kept_files;
#[cfg(test)]
mod newer_record_tests;
#[cfg(test)]
mod newer_store_tests;
#[cfg(test)]
mod other_file_tests;
mod other_files;
mod put_back;
mod records;
mod removal;
mod state;
mod whose;

pub use answers::{
    CannotTell, ChangedFile, ChangedGroup, ConversationChanges, FileChange, RefusedFile,
    RefusedGroup, ShownText, TurnBegun, UndoOutcome,
};
use kept_files::{RecordedRoot, prune_other_scans, read_scan, write_scan};
use other_files::{Bounds, OtherFiles};
pub use other_files::{MOST_OF_A_FILE, MOST_OF_A_TURN};
pub use removal::{EveryMark, MarkedBy, MarkedStore};
use removal::{Removal, delete_store};
use state::{
    Guard, NotedWrite, OpenTurn, PersonVersion, PersonWriteRunning, Rescanned, ScanRunning,
    StateCell, VaultState, known_under, lock, now_ms, states,
};
use whose::Judged;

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
const CONTENT_FOLDER: &str = "content";
const CONVERSATIONS_FOLDER: &str = "conversations";
const TALKS_FOLDER: &str = "talks";
const STORE_KEY_HEX: usize = 16;
const MAX_CONVERSATION_ID_CHARS: usize = 200;
/// How many times a turn's start scans again when the state moved during its scan.
const BEGIN_ATTEMPTS: usize = 4;
fn write_json(path: &Path, value: &impl Serialize) -> Result<(), UndoError> {
    write_durably(path, &serde_json::to_vec(value)?)?;
    Ok(())
}

#[derive(Clone, Copy)]
struct Retention {
    keep_for_ms: i64,
    keep_bytes: u64,
}

/// Whose end nobody will tell of.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EndsTurns {
    /// The page is gone. A turn that is told by its calls belongs to a run, which goes on.
    OfAPage,
    Every,
}

pub struct UndoStore {
    dir: PathBuf,
    root: PathBuf,
    retention: Retention,
    bounds: Bounds,
}

/// `changed` less what a person wrote: a file the person left as the scan found it is not the
/// agent's at all, and one the agent wrote after them goes back to the person's bytes.
fn without_person_writes(
    changed: Vec<GroupFile>,
    person: &BTreeMap<String, NotedWrite>,
) -> Vec<GroupFile> {
    let changed = changed
        .into_iter()
        .map(|file| over_the_persons(file, person));
    changed.filter(|file| file.before != file.after).collect()
}

fn over_the_persons(mut file: GroupFile, person: &BTreeMap<String, NotedWrite>) -> GroupFile {
    if let Some(NotedWrite { version, .. }) = person.get(&file.path) {
        file.before = version.as_ref().map(|version| version.hash.clone());
        file.before_mode = version.as_ref().and_then(|version| version.mode);
    }
    file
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
            bounds: Bounds::default(),
        }
    }

    /// Where the lines about the vault's conversations stand: they go with the store.
    pub fn talks_folder(&self) -> PathBuf {
        self.dir.join(TALKS_FOLDER)
    }

    /// Before the first line is written: a launch deletes only a store that says whose it is.
    pub fn make_talks_folder(&self) -> Result<PathBuf, UndoError> {
        let folder = self.talks_folder();
        fs::create_dir_all(&folder)?;
        if matches!(RecordedRoot::read(&self.dir)?, RecordedRoot::Absent) {
            RecordedRoot::write(&self.dir, &self.root)?;
        }
        Ok(folder)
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

    /// Runs a person's write through the app (`write`) and, while an agent turn is open or a scan
    /// runs, notes what it left in each file it touched: `relative`, and every tracked file below
    /// it for a folder. The group that closes next leaves those files out, so an undo never takes
    /// back the person's own edit. An `Err` says the write changed nothing, so what is there is not
    /// the person's and is not noted.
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
                let mut known = state
                    .scan
                    .as_ref()
                    .map_or_else(Vec::new, |scan| paths_at(scan, relative));
                if state.other_files.copies(relative) && !known.iter().any(|path| path == relative)
                {
                    known.push(relative.to_owned());
                }
                (known, self.content(&mut state))
            })
        };
        let running = PersonWriteRunning(&cell);
        let written = write();
        if written.is_ok()
            && let Some((known, content)) = noting
        {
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

    /// Closes the open turns of every vault under `stores_root` that `ends`: no end will come of them. A store whose folder left the list meanwhile goes instead; fails when one of those
    /// could not be deleted.
    pub fn end_open_turns(stores_root: &Path, ends: EndsTurns) -> Result<(), UndoError> {
        let mut forgotten = Ok(());
        for (dir, cell) in known_under(stores_root) {
            let mut state = cell.lock();
            let is_kept_by_its_run = state
                .open
                .as_ref()
                .is_some_and(|open| open.is_told_by_calls);
            if ends == EndsTurns::OfAPage && is_kept_by_its_run {
                continue;
            }
            if matches!(state.removal, Removal::Store) {
                state.open = None;
                let deleted = delete_store(&dir, &cell, state);
                forgotten = forgotten.and(deleted);
                continue;
            }
            let turn = state.open.take();
            if turn.is_none() && matches!(state.removal, Removal::None) {
                continue;
            }
            let Ok(RecordedRoot::Own(root)) = RecordedRoot::read(&dir) else {
                continue;
            };
            let store = Self {
                retention: Self::new(stores_root, &root).retention,
                bounds: Bounds::default(),
                dir,
                root,
            };
            if let Some(turn) = turn {
                let _ = store.finish_locked(&cell, state, turn, false, AgentWindow::Unknown);
            } else {
                let deleted = store.delete_all_but_the_kept_turn(&mut state);
                forgotten = forgotten.and(deleted);
            }
        }
        forgotten
    }

    fn state(&self) -> Arc<StateCell> {
        let cell = lock(states()).entry(self.dir.clone()).or_default().clone();
        // A crash between a temporary file's write and its rename leaves the temporary file.
        cell.swept.call_once(|| {
            let now = SystemTime::now();
            prune_other_scans(&self.dir, now);
            confined_files::prune_set_aside(&self.dir, now);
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

    fn write_record(&self, record: &ConversationRecord) -> Result<(), UndoError> {
        write_json(&self.record_path(&record.conversation_id), record)
    }

    fn load_scan(&self, state: &mut VaultState) {
        if state.scan.is_none() {
            // An unreadable scan only costs a full read of the vault.
            state.scan = Some(Arc::new(read_scan(&self.dir).unwrap_or_default()));
        }
    }

    fn save_scan(&self, state: &VaultState) -> Result<(), UndoError> {
        match &state.scan {
            Some(scan) => write_scan(&self.dir, scan),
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
        let others = guard.other_files.paths();
        let noted_before = guard.note_seq;
        guard.scanning = true;
        let began_ms = now_ms();
        drop(guard);
        let running = ScanRunning(cell);
        let scanned = scan(&self.root, &previous, &content, &others).and_then(|scanned| {
            // A record or a scan written next names these copies, so they reach the disk first.
            content.flush()?;
            Ok(scanned)
        });
        let mut guard = cell.wait_until(cell.lock(), |state| state.person_writes_running == 0);
        guard.scanning = false;
        std::mem::forget(running);
        // Waiters wake once the caller, holding `guard`, has committed or dropped this scan.
        cell.changed.notify_all();
        let rescanned = scanned.map(|scanned| {
            let Scanned {
                next,
                cost,
                kept_changing,
                lost,
            } = scanned;
            guard.other_files.note_copies(&previous, &next);
            let unseen: BTreeSet<String> = previous.unseen.union(&next.unseen).cloned().collect();
            let mut changed = changed_files(&previous, &next, &unseen);
            changed.retain(|file| !lost.contains(&file.path));
            for path in lost {
                guard.watches_instead(path);
            }
            Rescanned {
                began_ms,
                changed,
                unseen,
                next,
                kept_changing,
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
            began_ms,
            ..
        } = rescanned;
        state.scan_began_ms = began_ms;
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
        let state = cell.lock();
        // The folder came back before the turn it left the list in ended.
        let is_ended = state
            .open
            .as_ref()
            .is_none_or(|open| open.conversation_id == conversation_id);
        if is_ended && (matches!(state.removal, Removal::Store) || self.is_cleared()?) {
            delete_store(&self.dir, &cell, state)?;
            return self.begin_turn(conversation_id, writes_through_app);
        }
        self.refuse_over_newer_records()?;
        let mut state = self.settle_cut_short(&cell, state);
        // The scan runs with no lock held, so a turn opened or a close failed meanwhile is settled
        // and the vault scanned again; another conversation's turn refuses this one.
        for _ in 0..BEGIN_ATTEMPTS {
            if let Some(open) = state.open.take() {
                if open.conversation_id != conversation_id {
                    state.open = Some(open);
                    return Err(UndoError::TurnOpenElsewhere);
                }
                let (next, finished) =
                    self.finish_locked(&cell, state, open, false, AgentWindow::Unknown);
                state = next;
                finished?;
            }
            let (next, settled) = self.settle_unclosed(&cell, state);
            state = next;
            settled?;
            self.delete_all_but_the_kept_turn(&mut state)?;
            state.other_files = OtherFiles::default();
            let (next, rescanned) = self.rescan(&cell, state);
            state = next;
            let rescanned = rescanned?;
            if state.open.is_some() || state.unclosed.is_some() {
                continue;
            }
            let cost = rescanned.cost;
            Self::commit_scan(&mut state, rescanned);
            state.unrecorded = None;
            state.open_questions.clear();
            self.save_scan(&state)?;
            RecordedRoot::write(&self.dir, &self.root)?;
            // A record is written only once a group is: a turn that writes nothing leaves none.
            let turns = self
                .read_record(conversation_id)?
                .map_or(0, |record| record.turns);
            OpenTurnMark::new(conversation_id, turns + 1).write(&self.dir)?;
            // From here the mark is this launch's own.
            state.looked_for_cut_short = true;
            state.last_turn_id += 1;
            let id = state.last_turn_id;
            state.open = Some(OpenTurn {
                conversation_id: conversation_id.to_string(),
                turn: turns + 1,
                id,
                writes_through_app,
                is_told_by_calls: false,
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

    /// A turn writes the mark and the vault's path, so it begins over neither of a newer Atlas's.
    fn refuse_over_newer_records(&self) -> Result<(), UndoError> {
        if matches!(OpenTurnMark::read(&self.dir)?, StoredRecord::Newer)
            || matches!(RecordedRoot::read(&self.dir)?, RecordedRoot::Newer)
        {
            return Err(UndoError::WrittenByNewerAtlas);
        }
        Ok(())
    }

    /// From now on each window of the turn tells of its calls ([`AgentWindow::Told`]).
    pub fn follow_calls(&self, conversation_id: &str, turn_id: &str) -> Result<(), UndoError> {
        let cell = self.state();
        let mut state = cell.lock();
        Self::open_turn(&state, conversation_id, turn_id)?;
        if let Some(open) = &mut state.open {
            open.is_told_by_calls = true;
        }
        Ok(())
    }

    /// Keeps a text that an undo may have to put back, though no look found it. Its name.
    pub fn keep_copy(&self, text: &[u8]) -> Result<String, UndoError> {
        let content = self.content(&mut self.state().lock());
        let hash = content_hash(text);
        content.put(&hash, text)?;
        Ok(hash)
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
    /// group was being scanned. What changed outside `window` is someone else's and joins no group.
    /// Returns how many files the group holds.
    pub fn close_group(
        &self,
        conversation_id: &str,
        turn_id: &str,
        join_latest: bool,
        window: AgentWindow,
    ) -> Result<usize, UndoError> {
        let cell = self.state();
        let state = cell.lock();
        let open = Self::open_turn(&state, conversation_id, turn_id)?;
        let (_state, closed) = self.close_group_locked(&cell, state, &open, join_latest, window);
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
        window: AgentWindow,
    ) -> (Guard<'s>, Result<usize, UndoError>) {
        let mut state = cell.wait_until(state, |state| !state.scanning);
        self.stop_copying_past_the_bounds(&mut state);
        let (mut state, rescanned) = self.rescan(cell, state);
        let window = match state.unrecorded.take() {
            Some(unrecorded) => unrecorded.joined(window),
            None => window,
        };
        state.unrecorded = Some(window.clone());
        let recorded = rescanned.and_then(|rescanned| {
            let record = self.read_record(&open.conversation_id)?;
            let earlier = record
                .as_ref()
                .map_or_default(|record| record.not_seen_in(open.turn));
            let now = now_ms();
            let judged = if let AgentWindow::Told(told) = &window {
                self.judged_by_calls(&mut state, &rescanned, told, &earlier)
            } else {
                let mut changed =
                    without_person_writes(rescanned.changed.clone(), &state.person_writes);
                changed.retain(|file| !below_any(&file.path, &earlier));
                let found = window.split(changed, &rescanned.next, state.scan_began_ms);
                Judged::by_time(found, join_latest, window.is_long(now))
            };
            let count = judged.agents.len();
            let not_copied = state.other_files.look(&self.root);
            if judged.is_news() || not_copied.is_news() || !rescanned.unseen.is_subset(&earlier) {
                let mut record =
                    record.unwrap_or_else(|| ConversationRecord::new(&open.conversation_id));
                record.turns = record.turns.max(open.turn);
                record.note_not_seen(open.turn, &rescanned.unseen);
                judged.note_in(&mut record, open.turn, now);
                not_copied.note_in(&mut record, open.turn, now);
                record.updated_at_ms = now;
                self.write_record(&record)?;
            }
            state.other_files.has_recorded(not_copied);
            state.open_questions = judged.into_open_questions(open.turn);
            // What is told of a file that kept changing is kept with the question about it.
            if rescanned.cost.unstable_files == 0 || matches!(window, AgentWindow::Told(_)) {
                state.unrecorded = None;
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
        window: AgentWindow,
    ) -> (Guard<'s>, Result<(), UndoError>) {
        let window = if open.is_told_by_calls {
            AgentWindow::Told(window.of_a_told_turn())
        } else {
            window
        };
        let (mut state, closed) = self.close_group_locked(cell, state, &open, join_latest, window);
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
        let deleted = self.delete_all_but_the_kept_turn(&mut state);
        (
            state,
            saved
                .and_then(|()| unmarked.map_err(UndoError::from))
                .and(deleted),
        )
    }

    /// Once per launch, before anything else is read or scanned: a turn an earlier launch left open
    /// is told in its conversation's record when it wrote files no group lists.
    fn settle_cut_short<'s>(&self, cell: &'s StateCell, mut state: Guard<'s>) -> Guard<'s> {
        if state.looked_for_cut_short {
            return state;
        }
        let mark = match OpenTurnMark::read(&self.dir) {
            Ok(StoredRecord::Own(mark)) => mark,
            Ok(StoredRecord::Absent | StoredRecord::Newer | StoredRecord::Damaged(_)) => {
                state.looked_for_cut_short = true;
                return state;
            }
            // Not known yet: the next call looks again.
            Err(_) => return state,
        };
        let has_baseline = read_scan(&self.dir).is_some();
        state.other_files = OtherFiles::of(&mark);
        let (mut state, rescanned) = self.rescan(cell, state);
        state.other_files = OtherFiles::default();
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
                let volume = Volume::of(&self.root);
                let changed = mark
                    .without_unmoved(changed, |path| MarkedStamp::at(&self.root, path, &volume));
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
            Some(unclosed) => self.finish_locked(
                cell,
                state,
                unclosed,
                false,
                AgentWindow::QuietUntil(now_ms()),
            ),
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
        window: AgentWindow,
    ) -> Result<(), UndoError> {
        let cell = self.state();
        let mut state = cell.lock();
        let open = Self::open_turn(&state, conversation_id, turn_id)?;
        state.open = None;
        // A folder that left the list keeps nothing, recorded or not.
        if matches!(state.removal, Removal::Store) {
            return delete_store(&self.dir, &cell, state);
        }
        let (mut state, finished) = self.finish_locked(&cell, state, open, join_latest, window);
        finished?;
        self.prune(&mut state)
    }
}
