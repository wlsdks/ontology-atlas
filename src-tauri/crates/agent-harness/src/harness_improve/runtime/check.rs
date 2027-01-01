//! One check of one repository: find its session files under each config home, read those whose
//! size or change time differs from the ledger, newest first, through a door that pauses when the
//! Mac gets busy, then rebuild the findings and keep only numbers.

use super::super::analysis::overlap;
use super::super::contract::{
    CheckRow, CommandKey, ConfigEntry, ConfigFs, ConfigMeta, EntryKind, FindingsInput, Kind,
    Ledger, MemoryFolder, Notice, Reason, Retention, SessionFile, SessionRow, SessionStartLoad,
    Status, WAIT_RULE,
};
use super::super::memory::folders::{Looked, folder_name, folder_path};
use super::super::memory::index::{Hold, INDEX_BYTE_LIMIT, INDEX_LINE_LIMIT};
use super::env::{Env, random_bytes, sha256_hex};
use super::roots::repo_roots;
use super::schedule::{PROBE_MS, SESSION_IDLE_MS, Trigger, running_holds};
use super::store::{DAY_MS, RepoState, Store, Waiting};
use super::{Runtime, set_progress};
use std::collections::{HashMap, HashSet};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

/// Claude Code cuts a longer folder name and adds a hash of the whole.
const FOLDER_NAME_MAX: usize = 200;

/// How a check ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum CheckEnd {
    Done {
        files_read: u32,
    },
    /// Switched off before it ended; nothing it read was kept.
    Off,
    /// The repository has no notice, is no longer granted, or its store could not be written.
    Skipped,
}

/// A working folder's own project folder, a cut name's folders, and its agent worktrees under
/// `.claude/worktrees/`. A sibling that only shares a prefix (`<repo>-web`) is never opened.
fn is_repo_folder(name: &str, encoded: &str) -> bool {
    if name == encoded || name.starts_with(&format!("{encoded}--claude-worktrees-")) {
        return true;
    }
    encoded.len() > FOLDER_NAME_MAX
        && encoded
            .get(..FOLDER_NAME_MAX)
            .is_some_and(|cut| name.starts_with(&format!("{cut}-")))
}

/// A session id as Claude Code names its files: 36 characters of hex and dashes.
fn is_session_id(name: &str) -> bool {
    name.len() == 36 && name.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
}

/// One session or subagent file found, with the names its ledger row is keyed by.
#[derive(Debug, Clone)]
pub(crate) struct FoundFile {
    pub(crate) file: SessionFile,
    pub(crate) session_id: String,
    pub(crate) subagent_name: String,
}

#[derive(Debug, Default)]
pub(crate) struct Found {
    /// The working folders a session of this repository can start in (`roots::repo_roots`).
    pub(crate) roots: Vec<PathBuf>,
    pub(crate) files: Vec<FoundFile>,
    pub(crate) folders: Vec<PathBuf>,
    pub(crate) partial: Vec<Reason>,
}

fn listed(fs: &dyn ConfigFs, path: &Path, partial: &mut Vec<Reason>) -> Vec<ConfigEntry> {
    match fs.read_dir(path) {
        Ok(entries) => entries,
        Err(Reason::NotFound) => Vec::new(),
        Err(reason) => {
            partial.push(reason);
            Vec::new()
        }
    }
}

fn found_file(
    fs: &dyn ConfigFs,
    path: PathBuf,
    subagent: bool,
    partial: &mut Vec<Reason>,
) -> Option<SessionFile> {
    match fs.metadata(&path) {
        Ok(ConfigMeta {
            kind: EntryKind::File,
            size,
            modified_at_ms,
        }) => Some(SessionFile {
            path,
            size,
            changed_at_ms: modified_at_ms,
            subagent,
            teammate: false,
        }),
        Ok(_) => {
            partial.push(Reason::NotRegular);
            None
        }
        Err(reason) => {
            partial.push(reason);
            None
        }
    }
}

/// The repository's session files under `homes`, through `fs`: `projects/<folder>/<id>.jsonl`
/// and `projects/<folder>/<id>/subagents/agent-*.jsonl`, in the folder of the checkout and of
/// each worktree Git lists for it. Links are listed, never followed.
pub(crate) fn find_sessions(fs: &dyn ConfigFs, homes: &[PathBuf], root: &Path) -> Found {
    let mut found = Found {
        roots: repo_roots(fs, root),
        ..Found::default()
    };
    let encoded: Vec<String> = found
        .roots
        .iter()
        .map(|root| folder_name(&root.to_string_lossy()))
        .collect();
    for home in homes {
        let projects = home.join("projects");
        for folder in listed(fs, &projects, &mut found.partial) {
            let name = folder.name.to_string_lossy();
            if folder.kind != EntryKind::Dir
                || !encoded.iter().any(|encoded| is_repo_folder(&name, encoded))
            {
                continue;
            }
            let folder_path = projects.join(&folder.name);
            for entry in listed(fs, &folder_path, &mut found.partial) {
                let entry_name = entry.name.to_string_lossy().into_owned();
                if let Some(stem) = entry_name.strip_suffix(".jsonl") {
                    if entry.kind != EntryKind::File {
                        found.partial.push(Reason::NotRegular);
                        continue;
                    }
                    let path = folder_path.join(&entry.name);
                    if let Some(file) = found_file(fs, path, false, &mut found.partial) {
                        found.files.push(FoundFile {
                            file,
                            session_id: stem.to_string(),
                            subagent_name: String::new(),
                        });
                    }
                } else if entry.kind == EntryKind::Dir && is_session_id(&entry_name) {
                    let subagents = folder_path.join(&entry.name).join("subagents");
                    for agent in listed(fs, &subagents, &mut found.partial) {
                        let agent_name = agent.name.to_string_lossy().into_owned();
                        if !(agent_name.starts_with("agent-") && agent_name.ends_with(".jsonl")) {
                            continue;
                        }
                        if agent.kind != EntryKind::File {
                            found.partial.push(Reason::NotRegular);
                            continue;
                        }
                        let path = subagents.join(&agent.name);
                        if let Some(file) = found_file(fs, path, true, &mut found.partial) {
                            found.files.push(FoundFile {
                                file,
                                session_id: entry_name.clone(),
                                subagent_name: agent_name,
                            });
                        }
                    }
                }
            }
            found.folders.push(folder_path);
        }
    }
    found
}

/// A row's key: SHA-256 of the install salt, the full session id and the subagent file name.
pub(crate) fn row_id(salt: &str, found: &FoundFile) -> String {
    sha256_hex(&[
        salt.as_bytes(),
        found.session_id.as_bytes(),
        found.subagent_name.as_bytes(),
    ])
}

/// A path as the person writes it, `~` for the home folder.
pub(crate) fn tilde(path: &Path) -> String {
    if let Some(home) = machine_calls::home::home_folder()
        && let Ok(rest) = path.strip_prefix(&home)
    {
        return Path::new("~").join(rest).to_string_lossy().into_owned();
    }
    path.to_string_lossy().into_owned()
}

/// Drops rows whose session file is gone and whose session is older than the retention; under
/// Off, every gone row.
pub(crate) fn prune(ledger: &mut Ledger, retention: Retention, now_ms: u64) {
    ledger.sessions.retain(|row| {
        !row.gone
            || retention.days().is_some_and(|days| {
                now_ms.saturating_sub(row.changed_at_ms) <= u64::from(days) * DAY_MS
            })
    });
}

/// The recheck a running check makes between files and at least every 5 s inside one.
pub(crate) struct Gate {
    env: Arc<Env>,
    store: Store,
    trigger: Mutex<Trigger>,
    last_probe_ms: AtomicU64,
    tripped: AtomicBool,
}

impl Gate {
    fn new(env: Arc<Env>, store: Store, trigger: Trigger) -> Self {
        let now = env.clock.now_ms();
        Self {
            env,
            store,
            trigger: Mutex::new(trigger),
            last_probe_ms: AtomicU64::new(now),
            tripped: AtomicBool::new(false),
        }
    }

    fn trigger(&self) -> Trigger {
        *self
            .trigger
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    fn promote_to_now(&self) {
        *self
            .trigger
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = Trigger::Now;
    }

    fn enabled(&self) -> bool {
        self.store.settings().checks_run()
    }

    /// Whether the check may go on now; records the probe.
    fn holds(&self) -> bool {
        self.last_probe_ms
            .store(self.env.clock.now_ms(), Ordering::SeqCst);
        self.enabled() && running_holds(&*self.env.gauge, self.trigger())
    }

    /// Inside a file: probes once 5 s passed since the last probe, and trips when it fails.
    fn probe_if_due(&self) -> bool {
        if self.tripped.load(Ordering::SeqCst) {
            return false;
        }
        let since = self
            .env
            .clock
            .now_ms()
            .saturating_sub(self.last_probe_ms.load(Ordering::SeqCst));
        if since >= PROBE_MS && !self.holds() {
            self.tripped.store(true, Ordering::SeqCst);
            return false;
        }
        true
    }
}

/// The config-home door a check reads session files through: each read rechecks the gate when
/// 5 s have passed, so a busy Mac stops the file within 5 s; the file is read again on resume.
struct GatedFs {
    inner: Arc<dyn ConfigFs>,
    gate: Arc<Gate>,
}

struct GatedRead {
    inner: Box<dyn Read + Send>,
    gate: Arc<Gate>,
}

impl Read for GatedRead {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        if !self.gate.probe_if_due() {
            return Err(io::Error::other("paused"));
        }
        self.inner.read(buffer)
    }
}

impl ConfigFs for GatedFs {
    fn open_read(&self, path: &Path) -> Result<Box<dyn Read + Send>, Reason> {
        let inner = self.inner.open_read(path)?;
        Ok(Box::new(GatedRead {
            inner,
            gate: Arc::clone(&self.gate),
        }))
    }

    fn read_dir(&self, path: &Path) -> Result<Vec<ConfigEntry>, Reason> {
        self.inner.read_dir(path)
    }

    fn metadata(&self, path: &Path) -> Result<ConfigMeta, Reason> {
        self.inner.metadata(path)
    }

    fn canonicalize(&self, path: &Path) -> Result<PathBuf, Reason> {
        self.inner.canonicalize(path)
    }
}

/// How a pause ended.
enum Paused {
    Resume,
    /// Checks were switched off.
    Off,
    /// The repository's history was deleted, forgotten or pruned meanwhile.
    Stale,
}

/// Waits in 5 s steps until the gate holds again.
fn pause(
    runtime: &Runtime,
    key: &str,
    gate: &Gate,
    generation: u64,
    done: u32,
    total: u32,
) -> Paused {
    set_progress(key, Status::Paused, done, total);
    (runtime.env.changed)(key);
    loop {
        runtime.env.clock.sleep_ms(PROBE_MS);
        if !gate.enabled() {
            return Paused::Off;
        }
        if runtime.generation(key) != generation {
            return Paused::Stale;
        }
        if runtime.take_request(key) {
            gate.promote_to_now();
        }
        if gate.holds() {
            break;
        }
    }
    gate.tripped.store(false, Ordering::SeqCst);
    set_progress(key, Status::Checking, done, total);
    (runtime.env.changed)(key);
    Paused::Resume
}

/// The chosen memory folder: the person's choice and no other, or without one the only folder there is,
/// where no place was left unread that may hold another.
pub(crate) fn chosen_folder(
    folders: &mut [MemoryFolder],
    chosen: Option<&str>,
    looked: Looked,
) -> Option<usize> {
    let index = match chosen {
        Some(id) => folders.iter().position(|folder| folder.id == id),
        None => (folders.len() == 1 && looked == Looked::Everywhere).then_some(0),
    };
    for (position, folder) in folders.iter_mut().enumerate() {
        folder.chosen = Some(position) == index;
    }
    index
}

/// Bytes of a session file read to find its first `cwd`.
const FIRST_CWD_MAX_BYTES: u64 = 4 * 1024 * 1024;
/// Records looked at to find it.
const FIRST_CWD_MAX_LINES: usize = 64;

/// What a session file records up to its first `cwd`: that folder, and the `teamName` an
/// agent-teams teammate's records carry. A teammate's conversation records all carry it, the first
/// one with its `cwd`; its lead's never do. Read through `fs` and dropped once compared.
#[derive(Debug, Default)]
struct Head {
    cwd: Option<String>,
    team: Option<String>,
}

fn head(fs: &dyn ConfigFs, path: &Path) -> Head {
    use std::io::BufRead;
    let mut head = Head::default();
    let Ok(reader) = fs.open_read(path) else {
        return head;
    };
    let reader = io::BufReader::new(reader.take(FIRST_CWD_MAX_BYTES));
    for line in reader.split(b'\n').take(FIRST_CWD_MAX_LINES) {
        let Ok(line) = line else {
            return head;
        };
        let Ok(record) = serde_json::from_slice::<serde_json::Value>(&line) else {
            continue;
        };
        if head.team.is_none() {
            head.team = record
                .get("teamName")
                .and_then(serde_json::Value::as_str)
                .map(str::to_owned);
        }
        if let Some(cwd) = record.get("cwd").and_then(serde_json::Value::as_str) {
            head.cwd = Some(cwd.to_string());
            return head;
        }
    }
    head
}

/// The lead's short session id in a team Claude Code named after its lead: `session-` and the
/// first 8 characters of the lead's session id. A team given its own name names no lead.
fn lead8(team: &str) -> Option<String> {
    team.strip_prefix("session-")
        .filter(|id| id.len() == 8 && id.bytes().all(|byte| byte.is_ascii_hexdigit()))
        .map(str::to_ascii_lowercase)
}

#[expect(
    clippy::option_option,
    reason = "the outer None is not asked or not read, the inner None is asked and empty"
)]
/// Where a session's files go: whether they are this repository's, and for an agent-teams
/// teammate, the lead it works for. `Some(None)` is a teammate whose lead is not named.
#[derive(Debug, Clone)]
struct Place {
    inside: bool,
    teammate: Option<Option<String>>,
}

/// Which sessions are this repository's: a session counts when its main file's first `cwd` is
/// the checkout, one of its listed worktrees, or a path under one; a subagent file follows its
/// session's main file, or its own first `cwd` when the main file is gone. A folder name alone
/// decides nothing, since two working folders can share one. The same lines tell an agent-teams
/// teammate, whose own top-level session is a run of its lead's, and its subagents follow it.
struct Boundary<'a> {
    fs: &'a dyn ConfigFs,
    roots: &'a [PathBuf],
    mains: std::collections::HashMap<&'a str, &'a SessionFile>,
    places: std::collections::HashMap<String, Place>,
}

impl<'a> Boundary<'a> {
    fn new(fs: &'a dyn ConfigFs, found: &'a Found) -> Self {
        let mains = found
            .files
            .iter()
            .filter(|found| !found.file.subagent)
            .map(|found| (found.session_id.as_str(), &found.file))
            .collect();
        Self {
            fs,
            roots: &found.roots,
            mains,
            places: std::collections::HashMap::new(),
        }
    }

    fn place(&mut self, found: &FoundFile) -> &Place {
        let (fs, roots, mains) = (self.fs, self.roots, &self.mains);
        self.places
            .entry(found.session_id.clone())
            .or_insert_with(|| {
                let path = mains
                    .get(found.session_id.as_str())
                    .map_or(&found.file.path, |main| &main.path);
                let head = head(fs, path);
                Place {
                    inside: head.cwd.is_some_and(|cwd| {
                        roots.iter().any(|root| Path::new(&cwd).starts_with(root))
                    }),
                    teammate: head.team.map(|team| lead8(&team)),
                }
            })
    }

    fn belongs(&mut self, found: &FoundFile) -> bool {
        self.place(found).inside
    }

    #[expect(
        clippy::option_option,
        reason = "the outer None is not asked or not read, the inner None is asked and empty"
    )]
    /// A teammate's file, or a subagent run inside one: `Some` with the lead's short session id
    /// when its team names one.
    fn teammate(&mut self, found: &FoundFile) -> Option<Option<String>> {
        self.place(found).teammate.clone()
    }
}

/// The SHA-256 of each memory folder's index a check read, or Atlas's own Keep or Undo left, so
/// Keep writes only over that index.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FolderIndex {
    pub(crate) id: String,
    pub(crate) sha256: Option<String>,
    /// `RepoState::index_writes` when a Keep or Undo set this hash; 0 when a check read it.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub(crate) written: u64,
}

#[expect(
    clippy::trivially_copy_pass_by_ref,
    reason = "serde's `skip_serializing_if` hands over a reference"
)]
fn is_zero(count: &u64) -> bool {
    *count == 0
}

/// What a check read, held until it is merged into the store under the lock.
struct CheckRead {
    rows: Vec<SessionRow>,
    present: HashSet<String>,
    partial: Vec<Reason>,
    folders: Vec<String>,
    memory_folders: Vec<MemoryFolder>,
    looked: Looked,
    indexes: Vec<FolderIndex>,
    held: Vec<Kind>,
    over_limit: bool,
    managed: bool,
    cleanup_days: Option<u32>,
    edited: Vec<String>,
    load: SessionStartLoad,
    files_read: u32,
    waiting: Waiting,
    /// `RepoState::index_writes` as the check began.
    index_writes: u64,
}

/// Runs one check of the repository `key`. Reads only after its notice rendered, and only while
/// it is granted and checks are on. A command's write during the check is never overwritten: the
/// check merges only its own part, under the store's lock, and discards its read when the
/// repository's history was deleted, forgotten or pruned meanwhile.
pub(crate) fn run_check(runtime: &Runtime, key: &str, trigger: Trigger) -> CheckEnd {
    let env = &runtime.env;
    let store = &runtime.store;
    let (state, settings, generation) = {
        let _guard = runtime.lock();
        super::actions::settle_pending_locked(runtime, key);
        let Ok(Some(mut state)) = store.state(key) else {
            return CheckEnd::Skipped;
        };
        if state.notice_shown_at_ms.is_none() || !(env.granted)(Path::new(&state.root)) {
            return CheckEnd::Skipped;
        }
        let settings = match store.settings_or_create() {
            Ok(settings) if settings.enabled => settings,
            Ok(_) => return CheckEnd::Off,
            Err(error) => {
                (env.log)(&format!(
                    "harness improve: settings not written ({:?})",
                    Reason::from_io(&error)
                ));
                return CheckEnd::Skipped;
            }
        };
        state.check_started_at_ms = Some(env.clock.now_ms());
        state.due_at_ms = None;
        if store.save_state(key, &mut state).is_err() {
            return CheckEnd::Skipped;
        }
        (state, settings, runtime.generation(key))
    };
    set_progress(key, Status::Checking, 0, 0);
    (env.changed)(key);

    let ended = match read(runtime, key, &state, &settings.salt, generation, trigger) {
        Ok(read) => commit(runtime, key, generation, read),
        Err(end) => end,
    };
    super::clear_progress(key);
    (env.changed)(key);
    ended
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// Reads the repository's changed session files and its memory folder; writes nothing.
fn read(
    runtime: &Runtime,
    key: &str,
    state: &RepoState,
    salt: &str,
    generation: u64,
    trigger: Trigger,
) -> Result<CheckRead, CheckEnd> {
    let env = Arc::clone(&runtime.env);
    let store = &runtime.store;
    let root = PathBuf::from(&state.root);
    let now = env.clock.now_ms();
    let homes = (env.homes)(&*env.fs);
    let found = find_sessions(&*env.fs, &homes, &root);
    let mut partial = found.partial.clone();
    let ledger = store.ledger(key).map_err(|_| CheckEnd::Skipped)?;

    let present: Vec<(String, &FoundFile)> = found
        .files
        .iter()
        .map(|file| (row_id(salt, file), file))
        .collect();
    let mut boundary = Boundary::new(&*env.fs, &found);
    let measured_before: HashMap<&str, &SessionRow> = ledger
        .sessions
        .iter()
        .map(|row| (row.id_hash.as_str(), row))
        .collect();
    let mut to_read: Vec<&(String, &FoundFile)> = present
        .iter()
        .filter(|(id, found)| {
            let idle = found.file.changed_at_ms.saturating_add(SESSION_IDLE_MS) <= now;
            let unchanged = measured_before.get(id.as_str()).is_some_and(|row| {
                row.size == found.file.size
                    && row.changed_at_ms == found.file.changed_at_ms
                    && measured_now(row)
            });
            idle && !unchanged
        })
        .collect();
    to_read.sort_by_key(|entry| std::cmp::Reverse(entry.1.file.changed_at_ms));
    to_read.retain(|(_, found)| boundary.belongs(found));
    // A teammate's file is read as a run of its lead's session, as a subagent run is.
    let to_read: Vec<(&String, SessionFile, Option<String>)> = to_read
        .into_iter()
        .map(|(id, found)| {
            let teammate = boundary.teammate(found);
            let file = SessionFile {
                subagent: found.file.subagent || teammate.is_some(),
                // A subagent a teammate started is a subagent like any other.
                teammate: !found.file.subagent && teammate.is_some(),
                ..found.file.clone()
            };
            (id, file, teammate.flatten())
        })
        .collect();
    let mut waiting = Waiting::default();
    for (_, found) in &present {
        let going = found.file.changed_at_ms.saturating_add(SESSION_IDLE_MS) > now;
        if going && boundary.belongs(found) {
            let count = if found.file.subagent || boundary.teammate(found).is_some() {
                &mut waiting.subagents
            } else {
                &mut waiting.sessions
            };
            *count = count.saturating_add(1);
        }
    }

    let total = u32::try_from(to_read.len()).unwrap_or(u32::MAX);
    set_progress(key, Status::Checking, 0, total);
    let gate = Arc::new(Gate::new(Arc::clone(&env), store.clone(), trigger));
    let gated = GatedFs {
        inner: Arc::clone(&env.fs),
        gate: Arc::clone(&gate),
    };
    let stopped = |paused: Paused| match paused {
        Paused::Resume => None,
        Paused::Off => Some(CheckEnd::Off),
        Paused::Stale => Some(CheckEnd::Skipped),
    };
    let command_key = CommandKey(random_bytes::<32>());
    let mut rows = Vec::new();
    for (index, (id, file, lead8)) in to_read.into_iter().enumerate() {
        let done = u32::try_from(index).unwrap_or(u32::MAX);
        loop {
            if runtime.generation(key) != generation {
                return Err(CheckEnd::Skipped);
            }
            if !gate.holds()
                && let Some(end) = stopped(pause(runtime, key, &gate, generation, done, total))
            {
                return Err(end);
            }
            let result = env
                .parts
                .read_session(&gated, &file, &command_key, salt.as_bytes());
            // A read the gate cut is never kept, even when the reader returned what it had.
            if gate.tripped.load(Ordering::SeqCst) {
                if let Some(end) = stopped(pause(runtime, key, &gate, generation, done, total)) {
                    return Err(end);
                }
                continue;
            }
            match result {
                Ok(mut row) => {
                    row.id_hash.clone_from(id);
                    row.subagent = file.subagent;
                    row.teammate = file.teammate;
                    row.size = file.size;
                    row.changed_at_ms = file.changed_at_ms;
                    if let Some(lead8) = &lead8 {
                        row.session8.clone_from(lead8);
                    }
                    row.gone = false;
                    rows.push(row);
                }
                Err(reason) => partial.push(reason),
            }
            break;
        }
        set_progress(key, Status::Checking, done + 1, total);
    }

    let memory = read_memory(env.as_ref(), &homes, &root, state.chosen_folder.as_deref());
    partial.extend(memory.partial);
    let load = SessionStartLoad {
        instruction_bytes: env.parts.instruction_bytes(&*env.fs, &root).unwrap_or(0),
        index_bytes: memory.index_bytes,
        index_lines: memory.index_lines,
        ..SessionStartLoad::default()
    };
    Ok(CheckRead {
        rows,
        present: present.iter().map(|(id, _)| id.clone()).collect(),
        partial,
        folders: found.folders.iter().map(|folder| tilde(folder)).collect(),
        memory_folders: memory.folders,
        looked: memory.looked,
        indexes: memory.indexes,
        held: memory.held,
        over_limit: memory.over_limit,
        managed: env.parts.managed(&*env.fs),
        cleanup_days: homes
            .iter()
            .find_map(|home| env.parts.cleanup_days(&*env.fs, home)),
        edited: edited_keeps(&*env.fs, &ledger),
        load,
        files_read: total,
        waiting,
        index_writes: state.index_writes,
    })
}

/// The repository's memory folders as they are now, and what a Keep asks of them.
#[derive(Default)]
pub(crate) struct MemoryRead {
    pub(crate) folders: Vec<MemoryFolder>,
    pub(crate) indexes: Vec<FolderIndex>,
    /// Kinds the chosen folder takes no note of.
    pub(crate) held: Vec<Kind>,
    looked: Looked,
    over_limit: bool,
    index_bytes: u64,
    index_lines: u32,
    partial: Vec<Reason>,
}

/// Finds the memory folders of `root` in every config home; writes nothing.
pub(crate) fn read_memory(
    env: &Env,
    homes: &[PathBuf],
    root: &Path,
    chosen_id: Option<&str>,
) -> MemoryRead {
    let mut memory = MemoryRead::default();
    for home in homes {
        let found = env.parts.discover(&*env.fs, home, root);
        memory.folders.extend(found.folders);
        memory.partial.extend(found.refused);
        if found.looked == Looked::NotEverywhere {
            memory.looked = Looked::NotEverywhere;
        }
    }
    for folder in &memory.folders {
        match env.parts.index_facts(&*env.fs, &folder_path(folder)) {
            Ok(facts) => memory.indexes.push(FolderIndex {
                id: folder.id.clone(),
                sha256: facts.map(|facts| facts.sha256),
                written: 0,
            }),
            Err(reason) => memory.partial.push(reason),
        }
    }
    let Some(chosen) = chosen_folder(&mut memory.folders, chosen_id, memory.looked)
        .and_then(|index| memory.folders.get(index))
        .map(folder_path)
    else {
        return memory;
    };
    if let Ok(Some(facts)) = env.parts.index_facts(&*env.fs, &chosen) {
        memory.index_bytes = facts.bytes;
        memory.index_lines = facts.lines;
    }
    for kind in Kind::ALL {
        match env.parts.hold(&*env.fs, &chosen, kind, HOLD_LOCALE) {
            Ok(Some(why)) => {
                memory.over_limit |= matches!(why, Hold::OverLimit { .. });
                memory.held.push(kind);
            }
            Ok(None) => {}
            Err(reason) => memory.partial.push(reason),
        }
    }
    memory
}

/// Whether a row was counted by today's reader: a row from before waiting turns were counted, or
/// counted under an earlier `WAIT_RULE`, is read again once, which also gives it its long commands.
fn measured_now(row: &SessionRow) -> bool {
    row.wait_rule >= WAIT_RULE
}

/// The locale a hold is measured in: the English line, the shortest the catalogue writes.
const HOLD_LOCALE: &str = "en";

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// Merges a check's read into the store under the lock: the ledger's rows and checks, the check's
/// own state fields and the rebuilt findings. Keeps, choices and dismissals stay as the commands
/// left them. Checks switched off meanwhile keep nothing.
fn commit(runtime: &Runtime, key: &str, generation: u64, read: CheckRead) -> CheckEnd {
    let env = &runtime.env;
    let store = &runtime.store;
    let _guard = runtime.lock();
    let settings = store.settings();
    if !settings.checks_run() {
        return CheckEnd::Off;
    }
    if runtime.generation(key) != generation {
        return CheckEnd::Skipped;
    }
    let (Ok(Some(mut state)), Ok(mut ledger), Ok(dismissed), Ok(previous)) = (
        store.state(key),
        store.ledger(key),
        store.dismissed(key),
        store.findings(key),
    ) else {
        return CheckEnd::Skipped;
    };
    let now = env.clock.now_ms();
    let mut measured_again = HashSet::with_capacity(read.rows.len());
    let mut rows = read.rows;
    // Of two readings of one session the later stays.
    rows.reverse();
    rows.retain(|row| measured_again.insert(row.id_hash.clone()));
    rows.reverse();
    ledger
        .sessions
        .retain(|old| !measured_again.contains(&old.id_hash));
    ledger.sessions.append(&mut rows);
    for row in &mut ledger.sessions {
        row.gone = !read.present.contains(&row.id_hash);
    }
    prune(&mut ledger, settings.retention(), now);
    let overlap_peak = overlap::apply(&mut ledger.sessions, now);

    let mut memory_folders = read.memory_folders;
    chosen_folder(
        &mut memory_folders,
        state.chosen_folder.as_deref(),
        read.looked,
    );
    let mut findings = env.parts.findings(&FindingsInput {
        now_ms: now,
        sessions: ledger.sessions.clone(),
        keeps: ledger.keeps.clone(),
        dismissed: dismissed.into_inner().dismissed,
        load: read.load.clone(),
        previous: previous.map(confined_files::Kept::into_inner),
        overlap_peak,
    });
    for proposal in &mut findings.proposals {
        if proposal.bytes_added == 0 {
            proposal.bytes_added = env
                .parts
                .bytes_added(proposal.kind, HOLD_LOCALE)
                .unwrap_or(0);
        }
    }
    if read.over_limit
        && !findings
            .notices
            .iter()
            .any(|notice| matches!(notice, Notice::OverLimit { .. }))
    {
        findings.notices.push(Notice::OverLimit {
            line_limit: INDEX_LINE_LIMIT,
            byte_limit: INDEX_BYTE_LIMIT,
            line: INDEX_LINE_LIMIT + 1,
        });
    }
    for judged in &findings.judgments {
        if let Some(keep) = ledger
            .keeps
            .iter_mut()
            .find(|keep| keep.keep_id == judged.keep_id && keep.undone_at_ms.is_none())
            && keep.judgment.is_none()
        {
            keep.judgment = Some(judged.judgment.clone());
        }
    }
    ledger.checks.push(CheckRow {
        at_ms: now,
        files_read: read.files_read,
        load: read.load,
    });

    state.memory_changed_at_ms = memory_folders
        .iter()
        .filter_map(|folder| folder.changed_at_ms)
        .max();
    state.memory_folders = memory_folders;
    // A Keep or Undo during the check left an index the check may have read before it.
    let mut indexes = read.indexes;
    for index in &mut indexes {
        if let Some(own) = state
            .folder_indexes
            .iter()
            .find(|own| own.id == index.id && own.written > read.index_writes)
        {
            index.clone_from(own);
        }
    }
    state.folder_indexes = indexes;
    state.held = read.held;
    state.managed = read.managed;
    state.cleanup_days = read.cleanup_days;
    state.edited = read.edited;
    state.folders = read.folders;
    state.partial = read.partial;
    state.waiting = read.waiting;
    state.checked_at_ms = Some(now);
    let saved = store
        .save_ledger(key, &mut ledger)
        .and_then(|()| store.save_findings(key, findings))
        .and_then(|()| store.save_state(key, &mut state));
    if let Err(error) = saved {
        (env.log)(&format!(
            "harness improve: check not saved ({:?})",
            Reason::from_io(&error)
        ));
        return CheckEnd::Skipped;
    }
    (env.log)(&format!(
        "harness improve: check read {} file(s), {} not read",
        read.files_read,
        state.partial.len()
    ));
    CheckEnd::Done {
        files_read: read.files_read,
    }
}

/// Keeps whose note no longer holds the bytes Atlas wrote. A note that cannot be read is not
/// called edited.
fn edited_keeps(fs: &dyn ConfigFs, ledger: &Ledger) -> Vec<String> {
    ledger
        .keeps
        .iter()
        .filter(|keep| keep.undone_at_ms.is_none())
        .filter(|keep| {
            let path = keep.write.memory_folder.join(&keep.write.note_file);
            let mut bytes = Vec::new();
            fs.open_read(&path)
                .ok()
                .and_then(|mut reader| reader.read_to_end(&mut bytes).ok())
                .is_some_and(|_| sha256_hex(&[&bytes]) != keep.write.note_sha256)
        })
        .map(|keep| keep.keep_id.clone())
        .collect()
}

/// Whether a main session of this repository settled since the last check began, or the memory
/// folder changed, or the repository was never checked. Lists folders and asks metadata; opens a
/// settled session file only to read its first `cwd`.
pub(crate) fn something_new(env: &Env, state: &RepoState, now_ms: u64) -> bool {
    let (Some(started), Some(_)) = (state.check_started_at_ms, state.checked_at_ms) else {
        return true;
    };
    let root = PathBuf::from(&state.root);
    let homes = (env.homes)(&*env.fs);
    let found = find_sessions(&*env.fs, &homes, &root);
    let mut boundary = Boundary::new(&*env.fs, &found);
    let settled = found.files.iter().any(|found| {
        !found.file.subagent
            && found.file.changed_at_ms > started
            && found.file.changed_at_ms.saturating_add(SESSION_IDLE_MS) <= now_ms
            && boundary.belongs(found)
    });
    if settled {
        return true;
    }
    let newest = homes
        .iter()
        .flat_map(|home| env.parts.discover(&*env.fs, home, &root).folders)
        .filter_map(|folder| folder.changed_at_ms)
        .max();
    newest.is_some_and(|newest| state.memory_changed_at_ms.is_none_or(|seen| newest > seen))
}

/// Kinds a Keep is still in force for.
pub(crate) fn kept_kinds(ledger: &Ledger) -> Vec<Kind> {
    ledger
        .keeps
        .iter()
        .filter(|keep| keep.undone_at_ms.is_none())
        .map(|keep| keep.kind)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::harness_improve::contract::SessionRow;

    #[test]
    fn folder_names_follow_claude_codes_encoding() {
        assert_eq!(
            folder_name("/Users/me/dev/ontology-atlas"),
            "-Users-me-dev-ontology-atlas"
        );
        assert_eq!(folder_name("/a/한"), "-a--");
    }

    #[test]
    fn a_team_named_after_its_lead_names_the_leads_short_session_id() {
        assert_eq!(lead8("session-7B1990d3").as_deref(), Some("7b1990d3"));
        assert_eq!(lead8("release-team"), None);
        assert_eq!(lead8("session-7b1990d"), None);
    }

    #[test]
    fn only_the_checkout_and_its_agent_worktrees_are_repository_folders() {
        let encoded = folder_name("/r/atlas");
        assert!(is_repo_folder("-r-atlas", &encoded));
        assert!(is_repo_folder("-r-atlas--claude-worktrees-slice", &encoded));
        assert!(!is_repo_folder("-r-atlas-web", &encoded));
        assert!(!is_repo_folder("-r-atl", &encoded));
    }

    fn row(id: &str, gone: bool, changed_at_ms: u64) -> SessionRow {
        SessionRow {
            id_hash: id.into(),
            gone,
            changed_at_ms,
            ..SessionRow::default()
        }
    }

    #[test]
    fn retention_drops_only_gone_rows_past_their_days() {
        let now = 200 * DAY_MS;
        let ledger = Ledger {
            sessions: vec![
                row("kept-present", false, 0),
                row("gone-10", true, now - 10 * DAY_MS),
                row("gone-31", true, now - 31 * DAY_MS),
                row("gone-121", true, now - 121 * DAY_MS),
                row("gone-366", true, now - 199 * DAY_MS),
            ],
            ..Ledger::default()
        };
        let ids = |retention| {
            let mut copy = ledger.clone();
            prune(&mut copy, retention, now);
            copy.sessions
                .into_iter()
                .map(|row| row.id_hash)
                .collect::<Vec<_>>()
        };
        assert_eq!(ids(Retention::D30), vec!["kept-present", "gone-10"]);
        assert_eq!(
            ids(Retention::D120),
            vec!["kept-present", "gone-10", "gone-31"]
        );
        assert_eq!(
            ids(Retention::D365),
            vec!["kept-present", "gone-10", "gone-31", "gone-121", "gone-366"]
        );
        assert_eq!(ids(Retention::Off), vec!["kept-present"]);
    }

    #[test]
    fn the_chosen_folder_is_the_persons_or_the_only_one() {
        let folder = |id: &str| MemoryFolder {
            id: id.into(),
            ..MemoryFolder::default()
        };
        let mut one = vec![folder("a")];
        let all = Looked::Everywhere;
        assert_eq!(chosen_folder(&mut one, None, Looked::NotEverywhere), None);
        assert_eq!(chosen_folder(&mut one, Some("gone"), all), None);
        assert!(!one[0].chosen);
        assert_eq!(chosen_folder(&mut one, None, all), Some(0));
        assert!(one[0].chosen);
        let mut two = vec![folder("a"), folder("b")];
        assert_eq!(chosen_folder(&mut two, None, all), None);
        assert_eq!(chosen_folder(&mut two, Some("b"), all), Some(1));
        assert!(!two[0].chosen && two[1].chosen);
        assert_eq!(chosen_folder(&mut two, Some("gone"), all), None);
    }
}
