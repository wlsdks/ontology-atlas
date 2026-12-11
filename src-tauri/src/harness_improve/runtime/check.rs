//! One check of one repository: find its session files under each config home, read those whose
//! size or change time differs from the ledger, newest first, through a door that pauses when the
//! Mac gets busy, then rebuild the findings and keep only numbers.

use super::super::contract::{
    CheckRow, CommandKey, ConfigEntry, ConfigFs, ConfigMeta, EntryKind, FindingsInput, Kind,
    Ledger, MemoryFolder, Reason, Retention, SessionFile, Status,
};
use super::env::{random_bytes, sha256_hex, Env};
use super::schedule::{running_holds, Trigger, PROBE_MS, SESSION_IDLE_MS};
use super::store::{Raised, RepoState, Store, DAY_MS};
use super::{set_progress, Runtime};
use std::collections::HashSet;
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

/// The folder name Claude Code gives a working folder: every UTF-16 unit outside `a-z`, `A-Z` and
/// `0-9` becomes `-` (Work status's rule, `agent_sessions/session_files/homes.rs`).
pub(crate) fn folder_name(path: &str) -> String {
    let mut name = String::with_capacity(path.len());
    for c in path.chars() {
        if c.is_ascii_alphanumeric() {
            name.push(c);
        } else {
            name.extend(std::iter::repeat_n('-', c.len_utf16()));
        }
    }
    name
}

/// The checkout's own folder, a cut name's folders, and its agent worktrees under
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
/// and `projects/<folder>/<id>/subagents/agent-*.jsonl`. Links are listed, never followed.
pub(crate) fn find_sessions(fs: &dyn ConfigFs, homes: &[PathBuf], root: &Path) -> Found {
    let encoded = folder_name(&root.to_string_lossy());
    let mut found = Found::default();
    for home in homes {
        let projects = home.join("projects");
        for folder in listed(fs, &projects, &mut found.partial) {
            let name = folder.name.to_string_lossy();
            if folder.kind != EntryKind::Dir || !is_repo_folder(&name, &encoded) {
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
    if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
        if let Ok(rest) = path.strip_prefix(&home) {
            return Path::new("~").join(rest).to_string_lossy().into_owned();
        }
    }
    path.to_string_lossy().into_owned()
}

/// `tilde` reversed.
pub(crate) fn untilde(path: &str) -> PathBuf {
    match (path.strip_prefix("~/"), std::env::var_os("HOME")) {
        (Some(rest), Some(home)) => PathBuf::from(home).join(rest),
        _ => PathBuf::from(path),
    }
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
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn promote_to_now(&self) {
        *self
            .trigger
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = Trigger::Now;
    }

    fn enabled(&self) -> bool {
        self.store.settings().enabled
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
}

/// Waits in 5 s steps until the gate holds again. False when the check was switched off.
fn pause(runtime: &Runtime, key: &str, gate: &Gate, done: u32, total: u32) -> bool {
    set_progress(key, Status::Paused, done, total);
    (runtime.env.changed)(key);
    loop {
        runtime.env.clock.sleep_ms(PROBE_MS);
        if !gate.enabled() {
            return false;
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
    true
}

/// The chosen memory folder: the person's choice while it still exists, else the only one.
pub(crate) fn chosen_folder(folders: &mut [MemoryFolder], chosen: Option<&str>) -> Option<usize> {
    let index = match chosen {
        Some(id) => folders.iter().position(|folder| folder.id == id),
        None => None,
    }
    .or_else(|| (folders.len() == 1).then_some(0));
    for (position, folder) in folders.iter_mut().enumerate() {
        folder.chosen = Some(position) == index;
    }
    index
}

/// Runs one check of the repository `key`. Reads only after its notice rendered, and only while
/// it is granted and checks are on.
pub(crate) fn run_check(runtime: &Runtime, key: &str, trigger: Trigger) -> CheckEnd {
    let env = &runtime.env;
    let store = &runtime.store;
    let Some(mut state) = store.state(key) else {
        return CheckEnd::Skipped;
    };
    let root = PathBuf::from(&state.root);
    if state.notice_shown_at_ms.is_none() || !(env.granted)(&root) {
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
    let started_at_ms = env.clock.now_ms();
    state.check_started_at_ms = Some(started_at_ms);
    state.due_at_ms = None;
    if store.save_state(key, &state).is_err() {
        return CheckEnd::Skipped;
    }
    set_progress(key, Status::Checking, 0, 0);
    (env.changed)(key);

    let ended = read_and_rebuild(
        runtime,
        key,
        &mut state,
        &settings.salt,
        settings.retention,
        trigger,
    );
    super::clear_progress(key);
    (env.changed)(key);
    ended
}

fn read_and_rebuild(
    runtime: &Runtime,
    key: &str,
    state: &mut RepoState,
    salt: &str,
    retention: Retention,
    trigger: Trigger,
) -> CheckEnd {
    let env = Arc::clone(&runtime.env);
    let store = &runtime.store;
    let root = PathBuf::from(&state.root);
    let now = env.clock.now_ms();
    let homes = (env.homes)();
    let found = find_sessions(&*env.fs, &homes, &root);
    let mut partial = found.partial.clone();
    let mut ledger = store.ledger(key);

    let present: Vec<(String, &FoundFile)> = found
        .files
        .iter()
        .map(|file| (row_id(salt, file), file))
        .collect();
    let mut to_read: Vec<&(String, &FoundFile)> = present
        .iter()
        .filter(|(id, found)| {
            let idle = found.file.changed_at_ms.saturating_add(SESSION_IDLE_MS) <= now;
            let unchanged = ledger.sessions.iter().any(|row| {
                &row.id_hash == id
                    && row.size == found.file.size
                    && row.changed_at_ms == found.file.changed_at_ms
            });
            idle && !unchanged
        })
        .collect();
    to_read.sort_by_key(|entry| std::cmp::Reverse(entry.1.file.changed_at_ms));

    let total = u32::try_from(to_read.len()).unwrap_or(u32::MAX);
    set_progress(key, Status::Checking, 0, total);
    let gate = Arc::new(Gate::new(Arc::clone(&env), store.clone(), trigger));
    let gated = GatedFs {
        inner: Arc::clone(&env.fs),
        gate: Arc::clone(&gate),
    };
    let command_key = CommandKey(random_bytes::<32>());
    let mut files_read = 0_u32;
    for (index, (id, found)) in to_read.into_iter().enumerate() {
        let done = u32::try_from(index).unwrap_or(u32::MAX);
        loop {
            if !gate.holds() && !pause(runtime, key, &gate, done, total) {
                return CheckEnd::Off;
            }
            match env
                .parts
                .read_session(&gated, &found.file, &command_key, salt.as_bytes())
            {
                Ok(mut row) => {
                    row.id_hash = id.clone();
                    row.subagent = found.file.subagent;
                    row.size = found.file.size;
                    row.changed_at_ms = found.file.changed_at_ms;
                    row.gone = false;
                    ledger.sessions.retain(|old| &old.id_hash != id);
                    ledger.sessions.push(row);
                    files_read += 1;
                    break;
                }
                Err(_) if gate.tripped.load(Ordering::SeqCst) => {
                    if !pause(runtime, key, &gate, done, total) {
                        return CheckEnd::Off;
                    }
                }
                Err(reason) => {
                    partial.push(reason);
                    break;
                }
            }
        }
        set_progress(key, Status::Checking, done + 1, total);
    }

    let present_ids: HashSet<&str> = present.iter().map(|(id, _)| id.as_str()).collect();
    for row in &mut ledger.sessions {
        row.gone = !present_ids.contains(row.id_hash.as_str());
    }
    prune(&mut ledger, retention, now);

    let mut folders = Vec::new();
    for home in &homes {
        match env.parts.discover(&*env.fs, home, &root) {
            Ok(found_folders) => folders.extend(found_folders),
            Err(Reason::NotFound) => {}
            Err(reason) => partial.push(reason),
        }
    }
    let chosen = chosen_folder(&mut folders, state.chosen_folder.as_deref());
    let chosen_path = chosen
        .and_then(|index| folders.get(index))
        .map(|folder| untilde(&folder.path));
    state.memory_changed_at_ms = folders
        .iter()
        .filter_map(|folder| folder.changed_at_ms)
        .max();
    state.managed = env.parts.managed(&*env.fs, &homes);
    state.cleanup_days = env.parts.cleanup_days(&*env.fs, &homes);
    let load = env
        .parts
        .session_start(&*env.fs, &homes, &root, chosen_path.as_deref());
    state.edited = edited_keeps(&*env.fs, &ledger);

    let findings = env.parts.findings(&FindingsInput {
        now_ms: now,
        sessions: ledger.sessions.clone(),
        keeps: ledger.keeps.clone(),
        dismissed: store.dismissed(key),
        load: load.clone(),
        previous: store.findings(key),
    });
    for judged in &findings.judgments {
        if let Some(keep) = ledger
            .keeps
            .iter_mut()
            .find(|keep| keep.keep_id == judged.keep_id && keep.undone_at_ms.is_none())
        {
            if keep.judgment.is_none() {
                keep.judgment = Some(judged.judgment.clone());
            }
        }
    }
    for proposal in &findings.proposals {
        if !state
            .raised
            .iter()
            .any(|raised| raised.kind == proposal.kind)
        {
            state.raised.push(Raised {
                kind: proposal.kind,
                at_ms: now,
            });
        }
    }
    ledger.checks.push(CheckRow {
        at_ms: now,
        files_read,
        load,
    });

    state.memory_folders = folders;
    state.folders = found.folders.iter().map(|folder| tilde(folder)).collect();
    state.partial = partial;
    state.checked_at_ms = Some(env.clock.now_ms());
    let saved = store
        .save_ledger(key, &ledger)
        .and_then(|()| store.save_findings(key, &findings))
        .and_then(|()| store.save_state(key, state));
    if let Err(error) = saved {
        (env.log)(&format!(
            "harness improve: check not saved ({:?})",
            Reason::from_io(&error)
        ));
        return CheckEnd::Skipped;
    }
    (env.log)(&format!(
        "harness improve: check read {files_read} file(s), {} not read",
        state.partial.len()
    ));
    CheckEnd::Done { files_read }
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

/// Whether a main session settled since the last check began, or the memory folder changed, or
/// the repository was never checked. Lists folders and asks metadata; opens no session file.
pub(crate) fn something_new(env: &Env, state: &RepoState, now_ms: u64) -> bool {
    let (Some(started), Some(_)) = (state.check_started_at_ms, state.checked_at_ms) else {
        return true;
    };
    let root = PathBuf::from(&state.root);
    let homes = (env.homes)();
    let found = find_sessions(&*env.fs, &homes, &root);
    let settled = found.files.iter().any(|found| {
        !found.file.subagent
            && found.file.changed_at_ms > started
            && found.file.changed_at_ms.saturating_add(SESSION_IDLE_MS) <= now_ms
    });
    if settled {
        return true;
    }
    let newest = homes
        .iter()
        .filter_map(|home| env.parts.discover(&*env.fs, home, &root).ok())
        .flatten()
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
        assert_eq!(chosen_folder(&mut one, None), Some(0));
        assert!(one[0].chosen);
        let mut two = vec![folder("a"), folder("b")];
        assert_eq!(chosen_folder(&mut two, None), None);
        assert_eq!(chosen_folder(&mut two, Some("b")), Some(1));
        assert!(!two[0].chosen && two[1].chosen);
        assert_eq!(chosen_folder(&mut two, Some("gone")), None);
    }
}
