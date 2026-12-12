//! The store under the app's data folder: `harness-improve/settings.json` (switch, retention and
//! the per-install salt, mode 0600) and one folder per repository, named by the SHA-256 of its
//! real path, mode 0700, holding `ledger.json`, `findings.json`, `dismissed.json`, `state.json`
//! and the `versions/` a Keep saves an index into. Every file carries `schema: 1`; a file with
//! another value, or one that does not parse, reads as absent and the next check rebuilds it.

use super::super::contract::{
    CheckInterval, Dismissed, Findings, Kind, Ledger, LedgerKeep, MemoryFolder, Reason, Retention,
    SCHEMA,
};
use super::check::FolderIndex;
use super::env::{hex, random_bytes, sha256_hex};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

pub(crate) const FOLDER: &str = "harness-improve";
const SETTINGS: &str = "settings.json";
pub(crate) const LEDGER: &str = "ledger.json";
pub(crate) const FINDINGS: &str = "findings.json";
pub(crate) const DISMISSED: &str = "dismissed.json";
pub(crate) const STATE: &str = "state.json";
pub(crate) const VERSIONS: &str = "versions";
pub(crate) const DAY_MS: u64 = 24 * 60 * 60 * 1000;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Settings {
    pub(crate) schema: u32,
    pub(crate) enabled: bool,
    pub(crate) retention: Retention,
    /// How often a check may start; settings written before it existed read the default.
    #[serde(default)]
    pub(crate) interval: CheckInterval,
    /// Keys every ledger row's id hash; drawn once per install, never shown.
    pub(crate) salt: String,
}

impl Settings {
    fn fresh() -> Self {
        Self {
            schema: SCHEMA,
            enabled: true,
            retention: Retention::default(),
            interval: CheckInterval::default(),
            salt: hex(&random_bytes::<32>()),
        }
    }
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

    pub(crate) fn root(&self) -> &Path {
        &self.root
    }

    pub(crate) fn repo_dir(&self, key: &str) -> PathBuf {
        self.root.join(key)
    }

    /// The settings as stored, or the defaults with no salt when none are; creates nothing.
    pub(crate) fn settings(&self) -> Settings {
        read_json(&self.root.join(SETTINGS)).unwrap_or_else(|| Settings {
            salt: String::new(),
            ..Settings::fresh()
        })
    }

    /// The settings, created with a fresh salt when there are none.
    pub(crate) fn settings_or_create(&self) -> io::Result<Settings> {
        if let Some(settings) = read_json::<Settings>(&self.root.join(SETTINGS)) {
            if !settings.salt.is_empty() {
                return Ok(settings);
            }
        }
        let settings = Settings {
            salt: hex(&random_bytes::<32>()),
            ..self.settings()
        };
        self.save_settings(&settings)?;
        Ok(settings)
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
            .map(|file| file.dismissed)
            .unwrap_or_default()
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
                    return Err(Reason::from_io(&error))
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
        let real = fs::canonicalize(folder).ok();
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
    let bytes = fs::read(path).ok()?;
    let value: serde_json::Value = serde_json::from_slice(&bytes).ok()?;
    if value.get("schema").and_then(serde_json::Value::as_u64) != Some(u64::from(SCHEMA)) {
        return None;
    }
    serde_json::from_value(value).ok()
}

/// Writes `name` in `dir` whole or not at all: a 0600 temporary file, synced, then renamed.
pub(crate) fn write_json<T: Serialize>(dir: &Path, name: &str, value: &T) -> io::Result<()> {
    let bytes = serde_json::to_vec(value).map_err(io::Error::other)?;
    let temporary = dir.join(format!(".{name}.{}.tmp", hex(&random_bytes::<6>())));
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
    let published = written.and_then(|()| fs::rename(&temporary, dir.join(name)));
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
