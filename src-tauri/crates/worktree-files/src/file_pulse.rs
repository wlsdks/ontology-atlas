//! The file-change pulse: macOS tells Atlas each time a file changes in a worktree drawn as a
//! room, and Atlas counts the changes per worktree. A notice's path is placed and judged, then
//! dropped: no file is opened or stat'ed, no name or path reaches the page, a log or a file, and
//! changes under `.git`, a build folder, or a path Git ignores are not counted. One watcher serves
//! every room, and it lives only while Work status is visible and the pulse is on.

#![cfg_attr(
    not(target_os = "macos"),
    allow(
        dead_code,
        reason = "only macOS watches, so the watcher's half is unused elsewhere"
    )
)]

pub(super) mod counts;
#[cfg(target_os = "macos")]
mod ignore_check;
#[cfg(test)]
mod tests;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::{Duration, Instant, SystemTime};

use atlas_contract::Late;
use notify_debouncer_full::notify::event::{CreateKind, ModifyKind, RemoveKind};
use notify_debouncer_full::notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;

use counts::{Others, Pulse, Verdict, VerdictBatch, WorktreePulse};

use agents_at_work::switch::Switch;

/// The page asks every 2 s while visible. Past this long without an ask, Rust takes the screen
/// as hidden: the watcher counts nothing and is ended, even if the page never said so.
static ASK_LAPSE_MS: AtomicU64 = AtomicU64::new(10_000);
/// The most one ask spends on Git's verdicts, whatever number of worktrees wait for one.
#[cfg(target_os = "macos")]
const CHECKS_SHARE: Duration = Duration::from_secs(10);
/// How many times per lapse the guard looks.
const LAPSE_CHECKS: u32 = 5;

fn ask_lapse() -> Duration {
    Duration::from_millis(ASK_LAPSE_MS.load(Ordering::Relaxed))
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(
    any(test, feature = "typescript"),
    derive(ts_rs::TS),
    ts(rename = "FilePulseRead")
)]
pub(crate) struct PulseRead {
    /// By worktree id: every drawn worktree Git lists.
    pub(crate) worktrees: BTreeMap<String, WorktreePulse>,
}

#[derive(Default)]
struct State {
    /// Only while this is on is anything watched or held, whoever asks.
    switch: Switch,
    pulse: Pulse,
    last_ask: Option<Instant>,
    /// The watcher that reported an error, so what it says is no longer everything.
    broken_watcher: Option<u64>,
}

fn state() -> &'static Arc<Mutex<State>> {
    static STATE: OnceLock<Arc<Mutex<State>>> = OnceLock::new();
    STATE.get_or_init(Arc::default)
}

struct Live {
    _watcher: RecommendedWatcher,
    roots: Vec<PathBuf>,
    accepted: Vec<PathBuf>,
    /// When the last root was accepted, in milliseconds since the epoch.
    since_ms: i64,
    /// Which watcher this is, so a lapse guard ends only its own.
    generation: u64,
}

/// What a watcher sees, and since when. The default sees nothing.
#[derive(Default)]
struct Watched {
    roots: Vec<PathBuf>,
    since_ms: i64,
    generation: u64,
}

impl Live {
    fn watched(&self) -> Watched {
        Watched {
            roots: self.accepted.clone(),
            since_ms: self.since_ms,
            generation: self.generation,
        }
    }
}

/// Held apart from `State`: dropping a watcher waits for its callback, which takes `State`.
/// Lock order: `ASKING`, then `WATCHER`, then `State`; the callback takes `State` alone.
static WATCHER: Mutex<Option<Live>> = Mutex::new(None);
static GENERATION: AtomicU64 = AtomicU64::new(0);

pub(super) fn now_ms() -> i64 {
    ::confined_files::epoch_milliseconds(SystemTime::now()).max(0)
}

/// One ask, pause or switch at a time, so a pause can never land inside an ask and be undone by it.
static ASKING: Mutex<()> = Mutex::new(());

/// A panic while a lock is held costs that one ask, never the pulse until Atlas is restarted.
fn held<T>(lock: &Mutex<T>) -> MutexGuard<'_, T> {
    lock.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The counts of each drawn worktree; those of a worktree not drawn now are dropped. `listed` is every worktree Git lists for the repository;
/// `drawn` the ids the page draws as rooms, of which only listed ones are watched, within
/// `soft_open_file_limit` (see `affordable_roots`). Asks Git about waiting paths through `check`
/// with no lock held, starts or moves the watcher, and answers from memory. `None` unless
/// switched on, also when switched off during the ask.
pub(crate) fn pulse_read(
    listed: Vec<(PathBuf, String)>,
    drawn: &[String],
    soft_open_file_limit: u64,
    check: impl FnMut(&VerdictBatch) -> Result<Option<Verdict>, Late>,
) -> Option<PulseRead> {
    read_rooms(
        listed,
        drawn,
        Others::Forgotten,
        soft_open_file_limit,
        check,
    )
}

/// What the watcher tells of the one worktree `id`, for a screen that draws no other. The counts of
/// the others wait for the screen that draws them.
pub(crate) fn pulse_of(
    listed: Vec<(PathBuf, String)>,
    id: &str,
    soft_open_file_limit: u64,
    check: impl FnMut(&VerdictBatch) -> Result<Option<Verdict>, Late>,
) -> Option<WorktreePulse> {
    let drawn = [id.to_string()];
    let others = Others::Resting;
    read_rooms(listed, &drawn, others, soft_open_file_limit, check)?
        .worktrees
        .remove(id)
}

fn read_rooms(
    listed: Vec<(PathBuf, String)>,
    drawn: &[String],
    others: Others,
    soft_open_file_limit: u64,
    mut check: impl FnMut(&VerdictBatch) -> Result<Option<Verdict>, Late>,
) -> Option<PulseRead> {
    let _asking = held(&ASKING);
    let (roots, batches) = {
        let mut state = held(state());
        if !state.switch.is_on() {
            return None;
        }
        state.last_ask = Some(Instant::now());
        state.pulse.set_rooms(listed, drawn, others);
        let batches = state.pulse.take_due_batches(Instant::now());
        (outermost(state.pulse.folders()), batches)
    };
    let verdicts: Vec<_> = batches
        .into_iter()
        .map(|batch| {
            let verdict = check(&batch);
            (batch, verdict)
        })
        .collect();
    let watched = watch(&roots, soft_open_file_limit);
    let mut state = held(state());
    if !state.switch.is_on() {
        return None;
    }
    let is_whole = state.broken_watcher != Some(watched.generation);
    state.pulse.mark_watched(|folder| {
        let is_seen = is_whole && watched.roots.iter().any(|root| folder.starts_with(root));
        is_seen.then_some(watched.since_ms)
    });
    for (batch, verdict) in verdicts {
        match verdict {
            Ok(verdict) => state
                .pulse
                .apply_verdicts(batch, verdict.as_ref(), now_ms()),
            Err(Late) => state.pulse.wait_again(batch),
        }
    }
    let worktrees = state.pulse.read(now_ms());
    Some(PulseRead { worktrees })
}

/// `git_check` for the batches of one ask. What they had no time for waits for the next ask, and the
/// counts in memory still go in time.
#[cfg(target_os = "macos")]
pub(crate) fn git_checks(
    budget: &atlas_contract::Budget,
) -> impl FnMut(&VerdictBatch) -> Result<Option<Verdict>, Late> {
    let budget = budget.share(CHECKS_SHARE);
    move |batch| git_check(batch, &budget)
}

/// The real verdict: `git check-ignore` in the batch's worktree.
#[cfg(target_os = "macos")]
pub(crate) fn git_check(
    batch: &VerdictBatch,
    budget: &atlas_contract::Budget,
) -> Result<Option<Verdict>, Late> {
    let limit = budget.at_most(ignore_check::TIME_LIMIT)?;
    let verdict = ignore_check::ignored_paths(&batch.folder, batch.relative_paths(), limit);
    if verdict.is_none() {
        budget.left()?;
    }
    Ok(verdict)
}

/// Folders not inside another: a recursive watch on the outer one already sees the inner.
fn outermost(mut folders: Vec<PathBuf>) -> Vec<PathBuf> {
    folders.sort();
    let mut kept: Vec<PathBuf> = Vec::new();
    for folder in folders {
        if !kept.iter().any(|outer| folder.starts_with(outer)) {
            kept.push(folder);
        }
    }
    kept
}

/// Open files macOS holds while it watches `root`: one per folder on its path and three for the
/// stream, as measured on macOS 27, plus one to spare.
fn watch_cost(root: &Path) -> u64 {
    root.components().count() as u64 + 4
}

/// The leading `roots` whose summed `watch_cost` fits in half the soft limit on open files, which
/// leaves the rest to the vault's watcher and the app. Past the limit `FSEventStreamCreate` fails,
/// and notify 9 then frees the stream's context twice.
fn affordable_roots(
    roots: &[PathBuf],
    soft_open_file_limit: u64,
) -> impl Iterator<Item = &PathBuf> {
    let budget = soft_open_file_limit / 2;
    let mut spent = 0;
    roots.iter().take_while(move |root| {
        spent += watch_cost(root);
        spent <= budget
    })
}

/// Watches exactly `roots`, rebuilding the watcher when they change; it sees the roots macOS
/// accepted among the affordable ones.
fn watch(roots: &[PathBuf], soft_open_file_limit: u64) -> Watched {
    let mut live = held(&WATCHER);
    if !held(state()).switch.is_on() {
        *live = None;
        return Watched::default();
    }
    if let Some(current) = live.as_ref()
        && current.roots == roots
    {
        return current.watched();
    }
    *live = None;
    if roots.is_empty() {
        return Watched::default();
    }
    let shared = Arc::clone(state());
    let generation = GENERATION.fetch_add(1, Ordering::Relaxed) + 1;
    let Ok(mut watcher) = notify_debouncer_full::notify::recommended_watcher(
        move |event: notify_debouncer_full::notify::Result<Event>| {
            take_told(&shared, generation, &event);
        },
    ) else {
        return Watched::default();
    };
    let accepted: Vec<PathBuf> = affordable_roots(roots, soft_open_file_limit)
        .filter(|root| watcher.watch(root, RecursiveMode::Recursive).is_ok())
        .cloned()
        .collect();
    let started = Live {
        _watcher: watcher,
        roots: roots.to_vec(),
        accepted,
        since_ms: now_ms(),
        generation,
    };
    let seen = started.watched();
    *live = Some(started);
    std::thread::spawn(move || end_when_unasked(generation));
    seen
}

/// Ends watcher `generation` once no ask came for `ask_lapse`, and returns when another watcher
/// replaced it. A thread of its own, since the watcher's callback cannot drop its own watcher.
fn end_when_unasked(generation: u64) {
    loop {
        std::thread::sleep(ask_lapse() / LAPSE_CHECKS);
        let mut live = held(&WATCHER);
        if live.as_ref().map(|current| current.generation) != Some(generation) {
            return;
        }
        let mut state = held(state());
        let lapsed = state
            .last_ask
            .is_none_or(|ask| ask.elapsed() >= ask_lapse());
        if lapsed {
            state.pulse.forget_waiting();
        }
        drop(state);
        if lapsed {
            let stopped = live.take();
            drop(live);
            drop(stopped);
            return;
        }
    }
}

/// A watcher that reports an error may have lost notices, so nothing it saw counts as seen until
/// another takes its place.
fn take_told(
    shared: &Mutex<State>,
    generation: u64,
    told: &notify_debouncer_full::notify::Result<Event>,
) {
    match told {
        Ok(event) => take_notice(shared, event),
        Err(_) => held(shared).broken_watcher = Some(generation),
    }
}

fn take_notice(shared: &Mutex<State>, event: &Event) {
    let mut state = held(shared);
    let asked_lately = state
        .last_ask
        .is_some_and(|ask| ask.elapsed() < ask_lapse());
    if !state.switch.is_on() || !asked_lately {
        return;
    }
    let at_ms = now_ms();
    if event.need_rescan() {
        state
            .pulse
            .dropped_notices(event.paths.first().map(PathBuf::as_path), at_ms);
        return;
    }
    if !is_counted_kind(event.kind) {
        return;
    }
    for path in &event.paths {
        state.pulse.notice(path, at_ms);
    }
}

/// A file made, written, renamed or removed; never a read, a folder, or a change of metadata.
pub(crate) fn is_counted_kind(kind: EventKind) -> bool {
    match kind {
        EventKind::Create(kind) => kind != CreateKind::Folder,
        EventKind::Remove(kind) => kind != RemoveKind::Folder,
        EventKind::Modify(kind) => !matches!(kind, ModifyKind::Metadata(_)),
        EventKind::Any | EventKind::Access(_) | EventKind::Other => false,
    }
}

/// Work status was hidden: the watcher stops, paths waiting for Git are dropped, and the counts
/// stay for when it is shown again. Waits for an ask in flight, so the ask cannot restart it.
pub fn stop_watching() {
    let _asking = held(&ASKING);
    let mut state = held(state());
    state.last_ask = None;
    state.pulse.forget_waiting();
    drop(state);
    drop_watcher();
}

/// Whether the person leaves the pulse on. Off stops the watcher and drops every count held,
/// waiting for an ask in flight.
pub fn set_watching(on: bool) {
    let _asking = held(&ASKING);
    let mut state = held(state());
    state.switch = Switch::of(on);
    state.last_ask = None;
    if !on {
        state.pulse.forget_counts();
    }
    drop(state);
    drop_watcher();
}

fn drop_watcher() {
    let stopped = held(&WATCHER).take();
    drop(stopped);
}

#[cfg(test)]
pub(crate) fn watcher_is_alive() -> bool {
    WATCHER.lock().is_ok_and(|live| live.is_some())
}

#[cfg(test)]
pub(crate) fn set_ask_lapse(lapse: Duration) {
    let lapse_ms = u64::try_from(lapse.as_millis()).unwrap_or(u64::MAX);
    ASK_LAPSE_MS.store(lapse_ms, Ordering::Relaxed);
}

#[cfg(test)]
pub(crate) fn waiting_paths() -> usize {
    state()
        .lock()
        .map_or(0, |state| state.pulse.waiting_paths())
}

/// A notice placed as the watcher would place it, for tests that cannot wait for macOS.
#[cfg(test)]
pub(crate) fn notice(path: &std::path::Path) {
    if let Ok(mut state) = state().lock() {
        state.pulse.notice(path, now_ms());
    }
}
