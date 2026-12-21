//! The store under the app's data folder: `harness-improve/settings.json` (switch, retention and
//! the per-install salt, mode 0600) and one folder per repository, named by the SHA-256 of its
//! real path, mode 0700, holding `ledger.json`, `findings.json`, `dismissed.json`, `state.json`
//! and the `versions/` a Keep saves an index into. Every file carries `schema: 1`. One of a larger
//! `schema` was written by a newer Atlas: it reads as absent and no write replaces it. Any other
//! value, or a file that does not parse, reads as absent and the next check rebuilds it; settings
//! that do not parse are set aside first (`docs/architecture/detail/persistence.md` 2.1).

use super::super::contract::{
    CheckInterval, Dismissed, Findings, Kind, Ledger, LedgerKeep, MemoryFolder, Reason, Retention,
    SCHEMA,
};
use super::check::FolderIndex;
use super::env::{random_bytes, sha256_hex};
use crate::lower_hex::lower_hex;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub(crate) const FOLDER: &str = "harness-improve";
const SETTINGS: &str = "settings.json";
pub(crate) const LEDGER: &str = "ledger.json";
pub(crate) const FINDINGS: &str = "findings.json";
pub(crate) const DISMISSED: &str = "dismissed.json";
pub(crate) const STATE: &str = "state.json";
pub(crate) const VERSIONS: &str = "versions";
pub(crate) const DAY_MS: u64 = 24 * 60 * 60 * 1000;

/// Who decided whether checks run (R-CFG-3).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Choice {
    /// Nothing is stored: off until a first-check notice renders, which is the consent.
    NotAsked,
    /// The notice rendered, or the person turned the switch.
    Chosen,
    /// `settings.json` was written by a newer Atlas: off, and never written over.
    KeptForNewerAtlas,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(from = "SettingsFile", into = "SettingsFile")]
pub(crate) struct Settings {
    pub(crate) schema: u32,
    /// Whether checks run now.
    pub(crate) enabled: bool,
    pub(crate) retention: Retention,
    pub(crate) interval: CheckInterval,
    /// Keys every ledger row's id hash; drawn once per install, never shown.
    pub(crate) salt: String,
    choice: Choice,
    /// Keys this build does not know, written back as found (R-CFG-6).
    kept: Map<String, Value>,
}

/// `settings.json` as written: `enabled` is absent until someone chose.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SettingsFile {
    schema: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    enabled: Option<bool>,
    retention: Retention,
    /// Settings written before it existed read the default.
    #[serde(default)]
    interval: CheckInterval,
    salt: String,
    #[serde(flatten)]
    kept: Map<String, Value>,
}

impl From<SettingsFile> for Settings {
    fn from(file: SettingsFile) -> Self {
        Self {
            schema: file.schema,
            enabled: file.enabled == Some(true),
            retention: file.retention,
            interval: file.interval,
            salt: file.salt,
            choice: if file.enabled.is_some() {
                Choice::Chosen
            } else {
                Choice::NotAsked
            },
            kept: file.kept,
        }
    }
}

impl From<Settings> for SettingsFile {
    fn from(settings: Settings) -> Self {
        let chosen = settings.enabled || settings.choice != Choice::NotAsked;
        Self {
            schema: settings.schema,
            enabled: chosen.then_some(settings.enabled),
            retention: settings.retention,
            interval: settings.interval,
            salt: settings.salt,
            kept: settings.kept,
        }
    }
}

impl Settings {
    fn defaults(choice: Choice) -> Self {
        Self {
            schema: SCHEMA,
            enabled: false,
            retention: Retention::default(),
            interval: CheckInterval::default(),
            salt: String::new(),
            choice,
            kept: Map::new(),
        }
    }

    /// The person's or the notice's choice, written with the next save.
    pub(crate) fn choose(&mut self, enabled: bool) {
        self.enabled = enabled;
        self.choice = Choice::Chosen;
    }

    /// What the switch and the status show: on while nobody was asked yet, as the first notice
    /// turns it on; off for a newer Atlas's settings.
    pub(crate) fn shown_on(&self) -> bool {
        self.enabled || self.choice == Choice::NotAsked
    }

    pub(crate) fn kept_for_newer_atlas(&self) -> bool {
        self.choice == Choice::KeptForNewerAtlas
    }
}

/// A store file this build would replace was written by a newer Atlas.
#[derive(Debug)]
pub(crate) struct WrittenByNewerAtlas(PathBuf);

impl std::fmt::Display for WrittenByNewerAtlas {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            formatter,
            "{} was written by a newer Atlas and is kept as it is",
            self.0.display()
        )
    }
}

impl std::error::Error for WrittenByNewerAtlas {}

/// A store file as this build finds it.
enum Stored<T> {
    Absent,
    Current(T),
    Newer,
    Damaged,
}

/// `state.json`: what the runtime remembers about one repository between checks.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RepoState {
    pub(crate) schema: u32,
    /// The repository's real path, as the person granted it.
    pub(crate) root: String,
    /// When `notice.firstCheck` first rendered for it; no check before.
    pub(crate) notice_shown_at_ms: Option<u64>,
    /// When the last check began; the person's interval counts from here.
    pub(crate) check_started_at_ms: Option<u64>,
    /// When a look first found the interval passed and something new; the 24 hours after which
    /// load no longer holds a check count from here. Cleared when a check begins.
    #[serde(default)]
    pub(crate) due_at_ms: Option<u64>,
    /// When the last check ended.
    pub(crate) checked_at_ms: Option<u64>,
    /// The newest memory folder change the last check saw.
    pub(crate) memory_changed_at_ms: Option<u64>,
    /// Keys this build does not know, written back as found.
    #[serde(flatten)]
    pub(crate) kept: Map<String, Value>,
    pub(crate) chosen_folder: Option<String>,
    pub(crate) memory_folders: Vec<MemoryFolder>,
    pub(crate) partial: Vec<Reason>,
    /// Config-home folders the sessions came from, `~` for the home folder.
    pub(crate) folders: Vec<String>,
    /// Keeps whose note the person changed after Atlas wrote it.
    pub(crate) edited: Vec<String>,
    pub(crate) managed: bool,
    pub(crate) cleanup_days: Option<u32>,
    /// The index SHA-256 the last check read in each memory folder; Keep writes over no other.
    #[serde(default)]
    pub(crate) folder_indexes: Vec<FolderIndex>,
    /// Counts Atlas's own Keeps and Undos that set an index hash, so a check that began before
    /// one does not put back the hash it read.
    #[serde(default)]
    pub(crate) index_writes: u64,
    /// A Keep saved before it writes and cleared once the ledger holds it; one still here after
    /// the app ended is settled by the next look, check or command (`actions::settle_pending`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) pending_keep: Option<PendingKeep>,
    /// Kinds held in the chosen memory folder: their note exists or the index is at its limit.
    #[serde(default)]
    pub(crate) held: Vec<Kind>,
    /// This repository's main sessions and subagent runs the last check left unread because
    /// they were still being written.
    #[serde(default)]
    pub(crate) waiting: Waiting,
}

/// A Keep under way: the ledger row it becomes, its `write` naming only the memory folder and the
/// note, and the language its note is written in.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PendingKeep {
    pub(crate) keep: LedgerKeep,
    pub(crate) locale: String,
}

/// Session files of a repository a check found still being written, main sessions and subagent
/// runs apart.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Waiting {
    pub(crate) sessions: u32,
    pub(crate) subagents: u32,
}

impl RepoState {
    pub(crate) fn new(root: &Path) -> Self {
        Self {
            schema: SCHEMA,
            root: root.to_string_lossy().into_owned(),
            notice_shown_at_ms: None,
            check_started_at_ms: None,
            due_at_ms: None,
            checked_at_ms: None,
            memory_changed_at_ms: None,
            kept: Map::new(),
            chosen_folder: None,
            memory_folders: Vec::new(),
            partial: Vec::new(),
            folders: Vec::new(),
            edited: Vec::new(),
            managed: false,
            cleanup_days: None,
            folder_indexes: Vec::new(),
            index_writes: 0,
            pending_keep: None,
            held: Vec::new(),
            waiting: Waiting::default(),
        }
    }
}

/// `dismissed.json`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DismissedFile {
    pub(crate) schema: u32,
    pub(crate) dismissed: Vec<Dismissed>,
}

impl Default for DismissedFile {
    fn default() -> Self {
        Self {
            schema: SCHEMA,
            dismissed: Vec::new(),
        }
    }
}

/// The repository key: SHA-256 of its real path, lower hex.
pub(crate) fn repo_key(root: &Path) -> String {
    sha256_hex(&[root.to_string_lossy().as_bytes()])
}

#[derive(Debug, Clone)]
pub(crate) struct Store {
    root: PathBuf,
}

impl Store {
    pub(crate) fn new(data: &Path) -> Self {
        Self {
            root: data.join(FOLDER),
        }
    }

    pub(crate) fn repo_dir(&self, key: &str) -> PathBuf {
        self.root.join(key)
    }

    /// The settings as stored, or the defaults with no salt when none are; creates nothing.
    pub(crate) fn settings(&self) -> Settings {
        match read_stored(&self.root.join(SETTINGS)) {
            Stored::Current(settings) => settings,
            Stored::Newer => Settings::defaults(Choice::KeptForNewerAtlas),
            Stored::Absent | Stored::Damaged => Settings::defaults(Choice::NotAsked),
        }
    }

    /// The settings, created with a fresh salt when there are none. Settings that do not parse
    /// are set aside first (R-CFG-8); a newer Atlas's are an error and stay as they are.
    pub(crate) fn settings_or_create(&self) -> io::Result<Settings> {
        let path = self.root.join(SETTINGS);
        let base = match read_stored::<Settings>(&path) {
            Stored::Current(settings) if !settings.salt.is_empty() => return Ok(settings),
            Stored::Current(settings) => settings,
            Stored::Newer => return Err(io::Error::other(WrittenByNewerAtlas(path))),
            Stored::Damaged => {
                set_aside_damaged(&path)?;
                Settings::defaults(Choice::NotAsked)
            }
            Stored::Absent => Settings::defaults(Choice::NotAsked),
        };
        let settings = Settings {
            salt: lower_hex(&random_bytes::<32>()),
            ..base
        };
        self.save_settings(&settings)?;
        Ok(settings)
    }

    /// A first-check notice rendered: the consent that turns checks on, unless someone already
    /// chose or a newer Atlas's settings are kept.
    pub(crate) fn consent_from_notice(&self) -> io::Result<()> {
        if self.settings().choice != Choice::NotAsked {
            return Ok(());
        }
        let mut settings = self.settings_or_create()?;
        settings.choose(true);
        self.save_settings(&settings)
    }

    pub(crate) fn save_settings(&self, settings: &Settings) -> io::Result<()> {
        ensure_private_dir(&self.root)?;
        write_json(&self.root, SETTINGS, settings)
    }

    /// The repository's folder, created 0700 under a 0700 store.
    pub(crate) fn ensure_repo(&self, key: &str) -> io::Result<PathBuf> {
        ensure_private_dir(&self.root)?;
        let dir = self.repo_dir(key);
        ensure_private_dir(&dir)?;
        Ok(dir)
    }

    pub(crate) fn state(&self, key: &str) -> Option<RepoState> {
        read_json(&self.repo_dir(key).join(STATE))
    }

    pub(crate) fn save_state(&self, key: &str, state: &RepoState) -> io::Result<()> {
        let dir = self.ensure_repo(key)?;
        write_json(&dir, STATE, state)
    }

    pub(crate) fn ledger(&self, key: &str) -> Ledger {
        read_json(&self.repo_dir(key).join(LEDGER)).unwrap_or_default()
    }

    pub(crate) fn save_ledger(&self, key: &str, ledger: &Ledger) -> io::Result<()> {
        let dir = self.ensure_repo(key)?;
        write_json(&dir, LEDGER, ledger)
    }

    pub(crate) fn findings(&self, key: &str) -> Option<Findings> {
        read_json(&self.repo_dir(key).join(FINDINGS))
    }

    pub(crate) fn save_findings(&self, key: &str, findings: &Findings) -> io::Result<()> {
        let dir = self.ensure_repo(key)?;
        write_json(&dir, FINDINGS, findings)
    }

    pub(crate) fn dismissed(&self, key: &str) -> Vec<Dismissed> {
        read_json::<DismissedFile>(&self.repo_dir(key).join(DISMISSED))
            .map_or_default(|file| file.dismissed)
    }

    pub(crate) fn save_dismissed(&self, key: &str, dismissed: Vec<Dismissed>) -> io::Result<()> {
        let dir = self.ensure_repo(key)?;
        write_json(
            &dir,
            DISMISSED,
            &DismissedFile {
                schema: SCHEMA,
                dismissed,
            },
        )
    }

    pub(crate) fn versions(&self, key: &str) -> io::Result<PathBuf> {
        let dir = self.ensure_repo(key)?.join(VERSIONS);
        ensure_private_dir(&dir)?;
        Ok(dir)
    }

    /// Every repository folder with a readable state, by key.
    pub(crate) fn repos(&self) -> Vec<(String, RepoState)> {
        let Ok(entries) = fs::read_dir(&self.root) else {
            return Vec::new();
        };
        let mut repos: Vec<(String, RepoState)> = entries
            .filter_map(Result::ok)
            .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
            .filter_map(|entry| {
                let key = entry.file_name().to_string_lossy().into_owned();
                self.state(&key).map(|state| (key, state))
            })
            .collect();
        repos.sort_by(|left, right| left.0.cmp(&right.0));
        repos
    }

    /// Bytes the store holds, and how many repositories it holds them for.
    pub(crate) fn size(&self) -> (u64, u32) {
        let count = fs::read_dir(&self.root).map_or(0, |entries| {
            entries
                .filter_map(Result::ok)
                .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
                .count()
        });
        (
            folder_bytes(&self.root),
            u32::try_from(count).unwrap_or(u32::MAX),
        )
    }

    /// Settings' Delete: every repository's rows, checks, Keeps, findings and saved versions. The
    /// notice flag, dismissals and the settings stay; the next check starts as a first check.
    pub(crate) fn delete_history(&self) -> Result<(), Reason> {
        for (key, mut state) in self.repos() {
            let dir = self.repo_dir(&key);
            for name in [LEDGER, FINDINGS] {
                remove_file_if_present(&dir.join(name))?;
            }
            match fs::remove_dir_all(dir.join(VERSIONS)) {
                Err(error) if error.kind() != io::ErrorKind::NotFound => {
                    return Err(Reason::from_io(&error));
                }
                _ => {}
            }
            state.check_started_at_ms = None;
            state.due_at_ms = None;
            state.checked_at_ms = None;
            state.memory_changed_at_ms = None;
            state.edited.clear();
            state.partial.clear();
            // A Keep its caller could not settle has no saved versions left to settle against.
            state.pending_keep = None;
            self.save_state(&key, &state)
                .map_err(|error| Reason::from_io(&error))?;
        }
        Ok(())
    }

    /// Deletes the history of every repository at `folder`, inside it, or holding it: the folder
    /// left the app's list. Paths compare as given and as real paths.
    pub(crate) fn forget(&self, folder: &Path) -> Vec<String> {
        let real = crate::verbatim::canonicalize(folder).ok();
        let mut forgotten = Vec::new();
        for (key, state) in self.repos() {
            let root = Path::new(&state.root);
            let related = |other: &Path| root.starts_with(other) || other.starts_with(root);
            if (related(folder) || real.as_deref().is_some_and(related))
                && fs::remove_dir_all(self.repo_dir(&key)).is_ok()
            {
                forgotten.push(key);
            }
        }
        forgotten
    }
}

fn remove_file_if_present(path: &Path) -> Result<(), Reason> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(Reason::from_io(&error)),
        _ => Ok(()),
    }
}

fn folder_bytes(path: &Path) -> u64 {
    let Ok(entries) = fs::read_dir(path) else {
        return 0;
    };
    entries
        .filter_map(Result::ok)
        .map(|entry| match entry.file_type() {
            Ok(kind) if kind.is_dir() => folder_bytes(&entry.path()),
            Ok(kind) if kind.is_file() => entry.metadata().map_or(0, |meta| meta.len()),
            _ => 0,
        })
        .sum()
}

/// A JSON file whose `schema` is this build's; anything else reads as absent.
pub(crate) fn read_json<T: DeserializeOwned>(path: &Path) -> Option<T> {
    match read_stored(path) {
        Stored::Current(value) => Some(value),
        Stored::Absent | Stored::Newer | Stored::Damaged => None,
    }
}

fn read_stored<T: DeserializeOwned>(path: &Path) -> Stored<T> {
    let Ok(bytes) = fs::read(path) else {
        return Stored::Absent;
    };
    let Ok(value) = serde_json::from_slice::<Value>(&bytes) else {
        return Stored::Damaged;
    };
    match value.get("schema").and_then(Value::as_u64) {
        Some(schema) if schema > u64::from(SCHEMA) => Stored::Newer,
        Some(schema) if schema == u64::from(SCHEMA) => {
            serde_json::from_value(value).map_or(Stored::Damaged, Stored::Current)
        }
        _ => Stored::Damaged,
    }
}

fn set_aside_damaged(path: &Path) -> io::Result<()> {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_millis());
    let stem = path
        .file_stem()
        .map_or_default(|stem| stem.to_string_lossy().into_owned());
    fs::rename(
        path,
        path.with_file_name(format!("{stem}.damaged-{stamp}.json")),
    )
}

/// Writes `name` in `dir` whole or not at all: a 0600 temporary file, synced, then renamed. A
/// file there of a newer Atlas's `schema` is never replaced.
pub(crate) fn write_json<T: Serialize>(dir: &Path, name: &str, value: &T) -> io::Result<()> {
    let target = dir.join(name);
    if matches!(read_stored::<Value>(&target), Stored::Newer) {
        return Err(io::Error::other(WrittenByNewerAtlas(target)));
    }
    let bytes = serde_json::to_vec(value).map_err(io::Error::other)?;
    let temporary = dir.join(format!(".{name}.{}.tmp", lower_hex(&random_bytes::<6>())));
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let written = options.open(&temporary).and_then(|mut file| {
        file.write_all(&bytes)?;
        file.sync_all()
    });
    let published = written.and_then(|()| fs::rename(&temporary, &target));
    if published.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    published
}

/// Creates `dir` when missing and holds it at 0700.
pub(crate) fn ensure_private_dir(dir: &Path) -> io::Result<()> {
    let mut builder = fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(dir)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = fs::metadata(dir)?.permissions().mode() & 0o777;
        if mode != 0o700 {
            fs::set_permissions(dir, fs::Permissions::from_mode(0o700))?;
        }
    }
    Ok(())
}
