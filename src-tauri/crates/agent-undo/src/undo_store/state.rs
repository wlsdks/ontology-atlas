//! One vault's in-memory state, shared by every call on its store, and the lock and signal its
//! scans and a person's writes wait on.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, Once, OnceLock, PoisonError};
use std::time::{SystemTime, UNIX_EPOCH};

use super::other_files::OtherFiles;
use super::removal::Removal;
use super::whose::OpenQuestion;
use crate::agent_window::AgentWindow;
use crate::content_store::ContentStore;
use crate::conversation_record::GroupFile;
use crate::vault_scan::{ScanCost, VaultScan};

#[derive(Clone)]
pub(super) struct OpenTurn {
    pub(super) conversation_id: String,
    /// The number its groups are recorded under in the conversation's record.
    pub(super) turn: u32,
    /// The handle the page holds, unique in this launch.
    pub(super) id: u64,
    /// The agent writes through the app's own write commands (the API-key agent), so what they
    /// write while the turn is open is the agent's, not a person's.
    pub(super) writes_through_app: bool,
    /// Whoever keeps it tells of each call, so a change is the agent's only where its texts prove it.
    pub(super) is_told_by_calls: bool,
}

/// What a person's write left in a file: its hash and mode, or `None` for a file it removed.
#[derive(Clone)]
pub(super) struct PersonVersion {
    pub(super) hash: String,
    pub(super) mode: Option<u32>,
}

/// A person's write as it was noted: what it left, and the note's place in the order of notes. A
/// scan that began after the note saw the write; one that began before may not have.
#[derive(Clone)]
pub(super) struct NotedWrite {
    pub(super) version: Option<PersonVersion>,
    pub(super) seq: u64,
}

#[derive(Default)]
pub(super) struct VaultState {
    /// The vault as the last scan found it; loaded from disk on first use. Shared, so a scan reads
    /// it with no lock held.
    pub(super) scan: Option<Arc<VaultScan>>,
    /// When that scan began, in milliseconds since the epoch; 0 for one an earlier launch saved.
    pub(super) scan_began_ms: i64,
    pub(super) open: Option<OpenTurn>,
    /// A turn whose last close failed. The scan is still the one before its writes, so the next
    /// close that succeeds records them under it.
    pub(super) unclosed: Option<OpenTurn>,
    /// When the agent may have written what the last close could not record: it failed, or a file
    /// kept changing while it was read. The next close counts from there.
    pub(super) unrecorded: Option<AgentWindow>,
    /// By the file, below the vault. Of the open turn, where it is told by its calls.
    pub(super) open_questions: BTreeMap<String, OpenQuestion>,
    /// Of the open turn, or of one whose last close failed.
    pub(super) other_files: OtherFiles,
    /// Files a person wrote through the app since the last scan, while a turn was open or a scan
    /// ran.
    pub(super) person_writes: BTreeMap<String, NotedWrite>,
    /// The number of the last note in `person_writes`.
    pub(super) note_seq: u64,
    /// A person's writes running now, with no lock held. A scan starts once none is and is judged
    /// once those that began during it are noted.
    pub(super) person_writes_running: usize,
    /// A scan reads the vault with no lock held; a second waits for it.
    pub(super) scanning: bool,
    /// What the open turn's end deletes, as the folder left the app's list during it.
    pub(super) removal: Removal,
    /// This launch has looked for a turn an earlier one left open.
    pub(super) looked_for_cut_short: bool,
    pub(super) last_turn_id: u64,
    pub(super) dropped_versions: usize,
    /// Opened on first use: its index is read once per launch, not once per call.
    pub(super) content: Option<Arc<ContentStore>>,
}

/// One vault's state, and the signal its waiters wait on: a scan ending or a person's write ending.
pub(super) struct StateCell {
    pub(super) state: Mutex<VaultState>,
    pub(super) changed: Condvar,
    /// The store's leftover temporary files are swept once per launch, on first use.
    pub(super) swept: Once,
}

pub(super) type Guard<'s> = MutexGuard<'s, VaultState>;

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
    pub(super) fn lock(&self) -> Guard<'_> {
        lock(&self.state)
    }

    pub(super) fn wait_until<'s>(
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
/// from the baseline the first one leaves. This is forgotten then, as its drop would wait for that lock.
pub(super) struct ScanRunning<'s>(pub(super) &'s StateCell);

impl Drop for ScanRunning<'_> {
    fn drop(&mut self) {
        self.0.lock().scanning = false;
        self.0.changed.notify_all();
    }
}

/// Counts a person's write down however it ends.
pub(super) struct PersonWriteRunning<'s>(pub(super) &'s StateCell);

impl Drop for PersonWriteRunning<'_> {
    fn drop(&mut self) {
        let mut state = self.0.lock();
        state.person_writes_running = state.person_writes_running.saturating_sub(1);
        drop(state);
        self.0.changed.notify_all();
    }
}

/// A scan's result: the next baseline, what moved since the last, and the last note it began after.
pub(super) struct Rescanned {
    /// When this scan began, in milliseconds since the epoch.
    pub(super) began_ms: i64,
    pub(super) next: VaultScan,
    /// Left out below `unseen`.
    pub(super) changed: Vec<GroupFile>,
    /// Files whose text nobody knows, as they were written while they were read. The scan has them as before.
    pub(super) kept_changing: BTreeSet<String>,
    /// The folders this scan or the one before could not list whole.
    pub(super) unseen: BTreeSet<String>,
    pub(super) cost: ScanCost,
    pub(super) noted_before: u64,
}

pub(super) fn states() -> &'static Mutex<HashMap<PathBuf, Arc<StateCell>>> {
    static STATES: OnceLock<Mutex<HashMap<PathBuf, Arc<StateCell>>>> = OnceLock::new();
    STATES.get_or_init(Default::default)
}

/// Every vault this process holds a state of, with its store under `stores_root`.
pub(super) fn known_under(stores_root: &Path) -> Vec<(PathBuf, Arc<StateCell>)> {
    lock(states())
        .iter()
        .filter(|(dir, _)| dir.starts_with(stores_root))
        .map(|(dir, state)| (dir.clone(), state.clone()))
        .collect()
}

pub(super) fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

pub(super) fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| {
            i64::try_from(since.as_millis()).unwrap_or(i64::MAX)
        })
}
