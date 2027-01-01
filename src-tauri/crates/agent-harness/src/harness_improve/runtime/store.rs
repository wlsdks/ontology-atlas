//! The store under the app's data folder: `harness-improve/settings.json` (switch, retention and
//! the per-install salt, mode 0600) and one folder per repository, named by the SHA-256 of its
//! real path, mode 0700, holding `ledger.json`, `findings.json`, `dismissed.json`, `state.json`
//! and the `versions/` a Keep saves an index into. Every file carries `schema: 1`. One of a larger
//! `schema` was written by a newer Atlas and keeps its bytes; a repository with one keeps its whole
//! folder, since its files name each other ([`Store::keeps_for_newer_atlas`]), until the person
//! asks for its deletion. Any other value, or a file that does not parse, reads as absent, and the
//! save that rebuilds it sets it aside. A file the system does not give is an error, never absent:
//! nothing is saved over it (`docs/architecture/detail/persistence.md` 2.1).

use super::super::contract::{
    CheckInterval, Dismissed, Findings, Kind, Ledger, LedgerKeep, MemoryFolder, OffReason, Reason,
    Retention, SCHEMA,
};
use super::check::FolderIndex;
use super::env::{random_bytes, sha256_hex};
use confined_files::fault_points::perform_read;
use confined_files::hex_digest as lower_hex;
use confined_files::{
    FileStamp, FormatStanding, Kept, StoredError, StoredRecord, format_standing, read_stored,
    replace_stored,
};
use serde::de::{DeserializeOwned, Error as _};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::SystemTime;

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
enum Choice {
    /// Off until a first-check notice renders, which is the consent.
    NotAsked,
    /// A notice rendered, or the person turned the switch.
    Chosen,
    /// Settings that did not parse were set aside: off until the person turns the switch, as
    /// what they had chosen is not known.
    SetAside,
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

/// `settings.json` as written. `enabled` is always there, as builds before the choice was kept
/// require it, and holds their default (on) until someone chose; `notAsked` says nobody did, and
/// those builds pass over it.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SettingsFile {
    schema: u32,
    #[serde(default)]
    enabled: Option<bool>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    not_asked: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    set_aside: bool,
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
        let choice = match file.enabled {
            _ if file.set_aside => Choice::SetAside,
            Some(_) if !file.not_asked => Choice::Chosen,
            _ => Choice::NotAsked,
        };
        Self {
            schema: file.schema,
            enabled: choice == Choice::Chosen && file.enabled == Some(true),
            retention: file.retention,
            interval: file.interval,
            salt: file.salt,
            choice,
            kept: file.kept,
        }
    }
}

impl From<Settings> for SettingsFile {
    fn from(settings: Settings) -> Self {
        let not_asked = settings.choice == Choice::NotAsked;
        Self {
            schema: settings.schema,
            enabled: Some(not_asked || settings.enabled),
            not_asked,
            set_aside: settings.choice == Choice::SetAside,
            retention: settings.retention,
            interval: settings.interval,
            salt: settings.salt,
            kept: settings.kept,
        }
    }
}

impl Settings {
    fn defaults() -> Self {
        Self {
            schema: SCHEMA,
            enabled: false,
            retention: Retention::default(),
            interval: CheckInterval::default(),
            salt: String::new(),
            choice: Choice::NotAsked,
            kept: Map::new(),
        }
    }

    fn set_aside() -> Self {
        Self {
            choice: Choice::SetAside,
            ..Self::defaults()
        }
    }

    /// The person's or the notice's choice, written with the next save.
    pub(crate) fn choose(&mut self, enabled: bool) {
        self.enabled = enabled;
        self.choice = Choice::Chosen;
    }
}

/// The settings as this build may use them.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum StoredSettings {
    Readable(Settings),
    /// A first-check notice rendered and its consent could not be written: off, and the next
    /// notice tries again.
    ConsentNotSaved(Settings),
    /// `settings.json` was written by a newer Atlas: off, and never written over.
    KeptForNewerAtlas,
    /// The system did not hand `settings.json` over, or the history that says whether anyone was
    /// asked: off until it does, and never written over.
    Unread,
}

impl StoredSettings {
    /// Whether checks run now.
    pub(crate) fn checks_run(&self) -> bool {
        matches!(self, Self::Readable(settings) if settings.enabled)
    }

    /// What the switch and the status show: on while nobody was asked yet, as the first notice
    /// turns it on.
    pub(crate) fn shown_on(&self) -> bool {
        matches!(self, Self::Readable(settings) if settings.enabled || settings.choice == Choice::NotAsked)
    }

    /// Why checks are off when the person did not turn them off.
    pub(crate) fn off_reason(&self) -> Option<OffReason> {
        match self {
            Self::Readable(settings) if settings.choice == Choice::SetAside => {
                Some(OffReason::DamagedSettings)
            }
            Self::Readable(_) => None,
            Self::ConsentNotSaved(_) => Some(OffReason::ConsentNotSaved),
            Self::KeptForNewerAtlas => Some(OffReason::NewerSettings),
            Self::Unread => Some(OffReason::UnreadSettings),
        }
    }

    pub(crate) fn retention(&self) -> Retention {
        self.values().map_or_default(|settings| settings.retention)
    }

    pub(crate) fn interval(&self) -> CheckInterval {
        self.values().map_or_default(|settings| settings.interval)
    }

    /// The stored values, when this build may read them.
    pub(crate) fn values(&self) -> Option<&Settings> {
        match self {
            Self::Readable(settings) | Self::ConsentNotSaved(settings) => Some(settings),
            Self::KeptForNewerAtlas | Self::Unread => None,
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
    /// The memory folders with the one a Keep writes in marked. An older Atlas marked the only one
    /// there was, also where the person had chosen another.
    pub(crate) fn folders_for_a_keep(&self) -> Vec<MemoryFolder> {
        let chosen = self.chosen_folder.as_deref();
        let mut folders = self.memory_folders.clone();
        for folder in &mut folders {
            folder.chosen &= chosen.is_none_or(|id| id == folder.id);
        }
        folders
    }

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
    /// The last first-check notice's consent could not be written.
    consent_not_saved: Arc<AtomicBool>,
    /// Which version of a file was asked whether a newer Atlas wrote it, and the answer.
    asked_if_newer: Arc<Mutex<HashMap<PathBuf, (FileStamp, bool)>>>,
}

impl Store {
    pub(crate) fn new(data: &Path) -> Self {
        let store = Self {
            root: data.join(FOLDER),
            consent_not_saved: Arc::new(AtomicBool::new(false)),
            asked_if_newer: Arc::default(),
        };
        let now = SystemTime::now();
        confined_files::prune_set_aside(&store.root, now);
        for key in store.keys().unwrap_or_default() {
            confined_files::prune_set_aside(&store.repo_dir(&key), now);
        }
        store
    }

    pub(crate) fn repo_dir(&self, key: &str) -> PathBuf {
        self.root.join(key)
    }

    fn read_settings(&self) -> io::Result<StoredRecord<Settings>> {
        read_own(&self.root.join(SETTINGS))
    }

    /// The settings as stored, or the defaults with no salt when none are; creates nothing.
    pub(crate) fn settings(&self) -> StoredSettings {
        let settings = match self.read_settings() {
            Ok(StoredRecord::Own(settings)) => Ok(settings.into_inner()),
            Ok(StoredRecord::Newer) => return StoredSettings::KeptForNewerAtlas,
            Ok(other) => self.first_settings(&other),
            Err(error) => Err(error),
        };
        match settings {
            Err(_) => StoredSettings::Unread,
            Ok(settings)
                if settings.choice == Choice::NotAsked
                    && self.consent_not_saved.load(Ordering::Relaxed) =>
            {
                StoredSettings::ConsentNotSaved(settings)
            }
            Ok(settings) => StoredSettings::Readable(settings),
        }
    }

    /// The settings when `stored` holds none this build reads. A notice that already rendered for a
    /// repository is the consent: builds before the choice was kept wrote no settings at the notice.
    fn first_settings(&self, stored: &StoredRecord<Settings>) -> io::Result<Settings> {
        if matches!(stored, StoredRecord::Damaged(_)) {
            return Ok(Settings::set_aside());
        }
        let mut settings = Settings::defaults();
        for key in self.keys()? {
            if self
                .state(&key)?
                .is_some_and(|state| state.notice_shown_at_ms.is_some())
            {
                settings.choose(true);
                break;
            }
        }
        Ok(settings)
    }

    /// The settings, created with a fresh salt when there are none. A newer Atlas's, and ones that
    /// cannot be read, are an error and stay as they are.
    pub(crate) fn settings_or_create(&self) -> io::Result<Kept<Settings>> {
        let mut settings = match self.read_settings()? {
            StoredRecord::Own(settings) => settings,
            other => {
                let first = self.first_settings(&other)?;
                other.with(first)?
            }
        };
        if settings.salt.is_empty() {
            settings.salt = lower_hex(&random_bytes::<32>());
            self.save_settings(&mut settings)?;
        }
        Ok(settings)
    }

    /// A first-check notice rendered: the consent that turns checks on, unless someone already
    /// chose. A newer Atlas's settings are left as they are and answer no error; a consent that
    /// could not be written shows checks off until the next notice writes it.
    pub(crate) fn consent_from_notice(&self) -> io::Result<()> {
        if self.settings() == StoredSettings::KeptForNewerAtlas {
            return Ok(());
        }
        let saved = self.settings_or_create().and_then(|mut settings| {
            if settings.choice != Choice::NotAsked {
                return Ok(());
            }
            settings.choose(true);
            self.save_settings(&mut settings)
        });
        self.consent_not_saved
            .store(saved.is_err(), Ordering::Relaxed);
        saved
    }

    /// The person turned the switch.
    pub(crate) fn choose(&self, enabled: bool) -> io::Result<()> {
        let mut settings = self.settings_or_create()?;
        settings.choose(enabled);
        self.save_settings(&mut settings)?;
        self.consent_not_saved.store(false, Ordering::Relaxed);
        Ok(())
    }

    pub(crate) fn save_settings(&self, settings: &mut Kept<Settings>) -> io::Result<()> {
        ensure_private_dir(&self.root)?;
        save(&self.root.join(SETTINGS), settings)
    }

    /// The repository's folder, created 0700 under a 0700 store.
    pub(crate) fn ensure_repo(&self, key: &str) -> io::Result<PathBuf> {
        ensure_private_dir(&self.root)?;
        let dir = self.repo_dir(key);
        ensure_private_dir(&dir)?;
        Ok(dir)
    }

    /// Whether a newer Atlas wrote any of the repository's files. This build then reads, checks and
    /// writes nothing of it, and deletes it only when the person asks ([`Self::delete_history`],
    /// [`Self::remove`]).
    pub(crate) fn keeps_for_newer_atlas(&self, key: &str) -> io::Result<bool> {
        let dir = self.repo_dir(key);
        for name in [STATE, LEDGER, FINDINGS, DISMISSED] {
            if self.is_newer(&dir.join(name))? {
                return Ok(true);
            }
        }
        Ok(false)
    }

    /// Reads only the file's `schema`, and only of a version not asked before: a ledger may be
    /// megabytes, and the look asks about every repository each minute. A known version is opened
    /// all the same, as nothing is written beside a file that another program holds.
    fn is_newer(&self, path: &Path) -> io::Result<bool> {
        // Taken before the file is opened, so what is read is never kept for a later version.
        let opened = FileStamp::of_name(path)
            .and_then(|version| Ok((version, perform_read(path, || fs::File::open(path))?)));
        let (version, file) = match opened {
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
            opened => opened?,
        };
        let known = self.asked_if_newer().get(path).copied();
        if let Some((_, answer)) = known.filter(|(asked, _)| *asked == version) {
            return Ok(answer);
        }
        let answer = confined_files::reads_as_newer(io::BufReader::new(file), "schema", SCHEMA)?;
        // A file replaced while it was read is asked again.
        if FileStamp::of_name(path).is_ok_and(|now| now == version) {
            self.asked_if_newer()
                .insert(path.to_path_buf(), (version, answer));
        }
        Ok(answer)
    }

    pub(super) fn asked_if_newer(&self) -> MutexGuard<'_, HashMap<PathBuf, (FileStamp, bool)>> {
        self.asked_if_newer
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    /// The repository's folder to write in, refused while it is kept for a newer Atlas.
    fn repo_to_write(&self, key: &str) -> io::Result<PathBuf> {
        if self.keeps_for_newer_atlas(key)? {
            return Err(StoredError::WrittenByNewerAtlas.into());
        }
        self.ensure_repo(key)
    }

    /// `None` too while the repository is kept for a newer Atlas.
    pub(crate) fn state(&self, key: &str) -> io::Result<Option<Kept<RepoState>>> {
        if self.keeps_for_newer_atlas(key)? {
            return Ok(None);
        }
        Ok(read_own(&self.repo_dir(key).join(STATE))?.own())
    }

    pub(crate) fn state_or_new(&self, key: &str, root: &Path) -> io::Result<Kept<RepoState>> {
        let stored = read_own(&self.repo_dir(key).join(STATE))?;
        Ok(stored.or_first(|| RepoState::new(root))?)
    }

    pub(crate) fn save_state(&self, key: &str, state: &mut Kept<RepoState>) -> io::Result<()> {
        save(&self.repo_to_write(key)?.join(STATE), state)
    }

    pub(crate) fn ledger(&self, key: &str) -> io::Result<Kept<Ledger>> {
        Ok(read_own(&self.repo_dir(key).join(LEDGER))?.or_first(Ledger::default)?)
    }

    pub(crate) fn save_ledger(&self, key: &str, ledger: &mut Kept<Ledger>) -> io::Result<()> {
        save(&self.repo_to_write(key)?.join(LEDGER), ledger)
    }

    pub(crate) fn findings(&self, key: &str) -> io::Result<Option<Kept<Findings>>> {
        Ok(read_own(&self.repo_dir(key).join(FINDINGS))?.own())
    }

    /// Findings are rebuilt whole by each check, so they replace whatever this build may.
    pub(crate) fn save_findings(&self, key: &str, findings: Findings) -> io::Result<()> {
        let path = self.repo_to_write(key)?.join(FINDINGS);
        save(&path, &mut read_own(&path)?.with(findings)?)
    }

    pub(crate) fn dismissed(&self, key: &str) -> io::Result<Kept<DismissedFile>> {
        Ok(read_own(&self.repo_dir(key).join(DISMISSED))?.or_first(DismissedFile::default)?)
    }

    pub(crate) fn save_dismissed(
        &self,
        key: &str,
        dismissed: &mut Kept<DismissedFile>,
    ) -> io::Result<()> {
        save(&self.repo_to_write(key)?.join(DISMISSED), dismissed)
    }

    pub(crate) fn versions(&self, key: &str) -> io::Result<PathBuf> {
        let dir = self.repo_to_write(key)?.join(VERSIONS);
        ensure_private_dir(&dir)?;
        Ok(dir)
    }

    /// The key of every repository folder, sorted, whichever build wrote it.
    pub(crate) fn keys(&self) -> io::Result<Vec<String>> {
        let entries = match fs::read_dir(&self.root) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
            entries => entries?,
        };
        let mut keys: Vec<String> = entries
            .filter_map(Result::ok)
            .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
            .filter_map(|entry| entry.file_name().into_string().ok())
            .filter(|name| name.len() == 64 && name.bytes().all(|byte| byte.is_ascii_hexdigit()))
            .collect();
        keys.sort_unstable();
        Ok(keys)
    }

    /// Every repository with a state this build reads, by key. One that cannot be read now is left
    /// out, for the next look to find.
    pub(crate) fn repos(&self) -> Vec<(String, Kept<RepoState>)> {
        let keys = self.keys().unwrap_or_default();
        keys.into_iter()
            .filter_map(|key| match self.state(&key) {
                Ok(state) => state.map(|state| (key, state)),
                Err(error) => {
                    log::warn!("the improve history of {key} could not be read: {error}");
                    None
                }
            })
            .collect()
    }

    /// Bytes the store holds, and how many repositories it holds them for.
    pub(crate) fn size(&self) -> (u64, u32) {
        let repositories = self.keys().map_or(0, |keys| keys.len());
        (
            folder_bytes(&self.root),
            u32::try_from(repositories).unwrap_or(u32::MAX),
        )
    }

    /// Settings' Delete: every repository's rows, checks, Keeps, findings and saved versions, and
    /// what was set aside of any. The notice flag, dismissals and the settings stay; the next check
    /// starts as a first check. A repository whose files a newer Atlas wrote, or no build can read,
    /// goes whole: this build cannot tell its history from the rest. One that fails keeps no other
    /// from being deleted; the first failure is the answer.
    pub(crate) fn delete_history(&self) -> io::Result<()> {
        let mut deleted = Ok(());
        for key in self.keys()? {
            let this_one = self.delete_history_of(&key);
            deleted = deleted.and(this_one);
        }
        deleted
    }

    fn delete_history_of(&self, key: &str) -> io::Result<()> {
        let Some(mut state) = self.state(key)? else {
            return self.remove(key);
        };
        for entry in fs::read_dir(self.repo_dir(key))? {
            let entry = entry?;
            let name = entry.file_name();
            if name == STATE || name == DISMISSED {
                continue;
            }
            if entry.file_type()?.is_dir() {
                fs::remove_dir_all(entry.path())?;
            } else {
                fs::remove_file(entry.path())?;
            }
        }
        state.check_started_at_ms = None;
        state.due_at_ms = None;
        state.checked_at_ms = None;
        state.memory_changed_at_ms = None;
        state.edited.clear();
        state.partial.clear();
        // A Keep its caller could not settle has no saved versions left to settle against.
        state.pending_keep = None;
        self.save_state(key, &mut state)
    }

    /// Every repository at `folder`, inside it, or holding it. Paths compare as given and as real
    /// paths. A state that names no root this build reads is matched by its key, which holds for a
    /// repository at `folder` or holding it and not for one inside.
    pub(crate) fn related_to(&self, folder: &Path) -> io::Result<Vec<String>> {
        let real = confined_files::verbatim::as_once_canonical(folder);
        let folders = || [folder, real.as_path()].into_iter();
        let holding: HashSet<String> = folders().flat_map(Path::ancestors).map(repo_key).collect();
        let mut related = Vec::new();
        for key in self.keys()? {
            let is_related = holding.contains(&key)
                || named_root(&self.repo_dir(&key).join(STATE))?.is_some_and(|root| {
                    folders().any(|folder| root.starts_with(folder) || folder.starts_with(&root))
                });
            if is_related {
                related.push(key);
            }
        }
        Ok(related)
    }

    /// Deletes everything of one repository.
    pub(crate) fn remove(&self, key: &str) -> io::Result<()> {
        match fs::remove_dir_all(self.repo_dir(key)) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
            _ => Ok(()),
        }
    }
}

/// The `root` a `state.json` names, whatever its `schema`; `None` where it names none.
fn named_root(state: &Path) -> io::Result<Option<PathBuf>> {
    #[derive(Deserialize)]
    struct Named {
        root: PathBuf,
    }
    let bytes = match perform_read(state, || fs::read(state)) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        // Named, as one such file refuses the removal of every folder.
        Err(error) => {
            return Err(io::Error::new(
                error.kind(),
                format!("{}: {error}", state.display()),
            ));
        }
        Ok(bytes) => bytes,
    };
    Ok(serde_json::from_slice(&bytes)
        .ok()
        .map(|named: Named| named.root))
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

fn read_own<T: DeserializeOwned>(path: &Path) -> io::Result<StoredRecord<T>> {
    read_stored(path, "schema", SCHEMA, |bytes| {
        let value: Value = serde_json::from_slice(bytes)?;
        if format_standing(&value, "schema", SCHEMA) != FormatStanding::Own {
            return Err(serde_json::Error::custom("no schema of this build"));
        }
        serde_json::from_value(value)
    })
}

fn save<T: Serialize>(path: &Path, kept: &mut Kept<T>) -> io::Result<()> {
    let bytes = serde_json::to_vec(&**kept)?;
    let _best_effort = replace_stored(path, kept, &bytes)?;
    Ok(())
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
