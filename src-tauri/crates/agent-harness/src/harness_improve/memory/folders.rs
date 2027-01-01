//! Where Claude Code keeps a repository's memory: config homes, the `projects/<name>/memory`
//! folder named after the repository's path, `autoMemoryDirectory` from user or managed settings
//! only (never project or local), and the managed settings file itself. Every read goes through
//! `ConfigFs`; the config home and `autoMemoryDirectory` are taken at their real paths, and no link
//! is followed below them.

use super::super::contract::{ConfigFs, EntryKind, MemoryFolder, Reason};
use super::index::{self, MEMORY_INDEX};
use super::normal_form;
use std::ffi::OsString;
use std::io::Read;
use std::path::{Path, PathBuf};

/// Claude Code cuts a longer folder name and adds a hash of the whole.
const FOLDER_NAME_MAX: usize = 200;
/// Entries of `projects/` looked at for one cut name.
const PROJECT_LISTING_CAP: usize = 4096;
/// A settings file larger than this is not read.
const SETTINGS_MAX_BYTES: u64 = 1024 * 1024;

/// Claude Code's managed settings file on this platform.
#[cfg(target_os = "macos")]
pub const MANAGED_SETTINGS: &[&str] =
    &["/Library/Application Support/ClaudeCode/managed-settings.json"];
#[cfg(target_os = "linux")]
pub const MANAGED_SETTINGS: &[&str] = &["/etc/claude-code/managed-settings.json"];
#[cfg(windows)]
pub const MANAGED_SETTINGS: &[&str] = &["C:\\Program Files\\ClaudeCode\\managed-settings.json"];
#[cfg(not(any(target_os = "macos", target_os = "linux", windows)))]
pub const MANAGED_SETTINGS: &[&str] = &[];

/// Whether every place was looked into where a memory folder may be.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Looked {
    #[default]
    Everywhere,
    /// Another folder may be where a place could not be read.
    NotEverywhere,
}

/// The memory folders found in one config home.
#[derive(Debug, Default)]
pub struct Discovered {
    pub folders: Vec<MemoryFolder>,
    /// Why a memory folder that is there was not read.
    pub refused: Option<Reason>,
    pub looked: Looked,
}

/// Where this machine's paths start: the home folder and the managed settings files.
#[derive(Debug, Clone, Default)]
pub(crate) struct Machine {
    pub home: Option<PathBuf>,
    pub managed: Vec<PathBuf>,
}

impl Machine {
    pub fn current() -> Self {
        Self {
            home: machine_calls::home::home_folder(),
            managed: MANAGED_SETTINGS.iter().map(PathBuf::from).collect(),
        }
    }
}

/// `~/.claude`, `CLAUDE_CONFIG_DIR` when this app's environment names an absolute one, and each
/// terminal profile's `home`, in that order, each once.
pub fn config_homes(fs: &dyn ConfigFs) -> Vec<PathBuf> {
    let configured = std::env::var_os("CLAUDE_CONFIG_DIR").map(PathBuf::from);
    match machine_calls::home::home_folder() {
        Some(home) => config_homes_from(fs, &home, configured),
        None => Vec::new(),
    }
}

pub(crate) fn config_homes_from(
    fs: &dyn ConfigFs,
    home: &Path,
    configured: Option<PathBuf>,
) -> Vec<PathBuf> {
    let mut homes = vec![home.join(".claude")];
    homes.extend(configured.filter(|path| path.is_absolute()));
    homes.extend(profile_homes(fs, home));
    let mut seen = std::collections::HashSet::new();
    homes.retain(|path| seen.insert(path.clone()));
    homes
}

/// Terminal profiles exist in the macOS app only.
#[cfg(not(target_os = "macos"))]
fn profile_homes(_: &dyn ConfigFs, _: &Path) -> Vec<PathBuf> {
    Vec::new()
}

/// `<profile>/home` folders under the terminal profile root, sorted, never through a link.
#[cfg(target_os = "macos")]
fn profile_homes(fs: &dyn ConfigFs, home: &Path) -> Vec<PathBuf> {
    let root = machine_calls::terminal_profiles::TERMINAL_PROFILE_ROOT
        .iter()
        .fold(home.to_path_buf(), |path, part| path.join(part));
    let Ok(entries) = fs.read_dir(&root) else {
        return Vec::new();
    };
    let mut homes: Vec<PathBuf> = entries
        .into_iter()
        .filter(|entry| entry.kind == EntryKind::Dir)
        .map(|entry| root.join(entry.name).join("home"))
        // One that cannot be read stays, so that what is looked for in it is known to be missed.
        .filter(|path| match fs.metadata(path) {
            Ok(meta) => meta.kind == EntryKind::Dir,
            Err(reason) => reason != Reason::NotFound,
        })
        .collect();
    homes.sort();
    homes.truncate(machine_calls::terminal_profiles::MAX_TERMINAL_PROFILES);
    homes
}

/// Whether `path` is a folder. One that cannot be asked about is none, and `looked` says so.
fn may_be_folder(fs: &dyn ConfigFs, path: &Path, looked: &mut Looked) -> bool {
    match fs.metadata(path) {
        Ok(meta) => meta.kind == EntryKind::Dir,
        Err(Reason::NotFound) => false,
        Err(_) => {
            *looked = Looked::NotEverywhere;
            false
        }
    }
}

/// A settings file's JSON object; `None` when it is missing, too large or not an object.
fn read_settings(
    fs: &dyn ConfigFs,
    path: &Path,
) -> Option<serde_json::Map<String, serde_json::Value>> {
    let file = fs.open_read(path).ok()?;
    let mut bytes = Vec::new();
    file.take(SETTINGS_MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.len() as u64 > SETTINGS_MAX_BYTES {
        return None;
    }
    match serde_json::from_slice(&bytes).ok()? {
        serde_json::Value::Object(map) => Some(map),
        _ => None,
    }
}

/// The settings files whose memory keys Atlas honours, managed first: managed, then the home's
/// user `settings.json`.
fn settings_in_order(
    fs: &dyn ConfigFs,
    config_home: &Path,
    machine: &Machine,
) -> Vec<serde_json::Map<String, serde_json::Value>> {
    machine
        .managed
        .iter()
        .cloned()
        .chain(std::iter::once(config_home.join("settings.json")))
        .filter_map(|path| read_settings(fs, &path))
        .collect()
}

/// Whether an organisation's managed settings file exists: then Copy replaces Keep and nothing
/// is written.
pub fn managed(fs: &dyn ConfigFs) -> bool {
    managed_in(fs, &Machine::current())
}

pub(crate) fn managed_in(fs: &dyn ConfigFs, machine: &Machine) -> bool {
    machine.managed.iter().any(|path| {
        fs.metadata(path)
            .is_ok_and(|meta| matches!(meta.kind, EntryKind::File | EntryKind::Link))
    })
}

/// Claude Code's own `cleanupPeriodDays`, managed first, for the Settings row; read-only.
pub fn claude_cleanup_days(fs: &dyn ConfigFs, config_home: &Path) -> Option<u32> {
    cleanup_days_in(fs, config_home, &Machine::current())
}

pub(crate) fn cleanup_days_in(
    fs: &dyn ConfigFs,
    config_home: &Path,
    machine: &Machine,
) -> Option<u32> {
    settings_in_order(fs, config_home, machine)
        .iter()
        .find_map(|settings| settings.get("cleanupPeriodDays")?.as_u64())
        .map(|days| u32::try_from(days).unwrap_or(u32::MAX))
}

/// `autoMemoryDirectory` from managed or user settings, `~` expanded; a relative path is ignored.
fn auto_memory_directory(
    fs: &dyn ConfigFs,
    config_home: &Path,
    machine: &Machine,
) -> Option<PathBuf> {
    let value = settings_in_order(fs, config_home, machine)
        .iter()
        .find_map(|settings| {
            settings
                .get("autoMemoryDirectory")?
                .as_str()
                .map(str::to_owned)
        })?;
    let path = match (value.as_str(), &machine.home) {
        ("~", Some(home)) => home.clone(),
        (rest, Some(home)) if rest.starts_with("~/") => home.join(&rest[2..]),
        (path, _) => PathBuf::from(path),
    };
    // The real path, so a Keep writes where Claude Code reads even through a linked folder.
    path.is_absolute()
        .then(|| confined_files::verbatim::canonicalize(&path).ok())
        .flatten()
}

/// The folder name Claude Code gives a working folder: every UTF-16 unit outside `a-z`, `A-Z` and
/// `0-9` becomes `-`. O(length).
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

/// The names `repo_root` may have been given: as spelled, and with Hangul composed or decomposed,
/// since one folder's path reaches Claude Code in either form and each counts its units apart.
fn folder_names(repo_root: &Path) -> Vec<String> {
    let spelled = repo_root.to_string_lossy();
    let mut names = vec![
        folder_name(&spelled),
        folder_name(&normal_form::compose(&spelled)),
        folder_name(&normal_form::decompose(&spelled)),
    ];
    let mut seen = std::collections::HashSet::new();
    names.retain(|name| seen.insert(name.clone()));
    names
}

/// `projects/<name>/memory` candidates under `config_home`, real folders only. A cut name matches
/// every folder that begins with its first 200 characters and a `-`.
fn default_folders(
    fs: &dyn ConfigFs,
    config_home: &Path,
    repo_root: &Path,
) -> (Vec<PathBuf>, Looked) {
    let projects = config_home.join("projects");
    let mut looked = Looked::Everywhere;
    if !may_be_folder(fs, &projects, &mut looked) {
        return (Vec::new(), looked);
    }
    let mut listing: Option<Vec<OsString>> = None;
    let mut folders = Vec::new();
    for name in folder_names(repo_root) {
        if name.len() <= FOLDER_NAME_MAX {
            folders.push(projects.join(&name));
            continue;
        }
        let prefix = format!("{}-", &name[..FOLDER_NAME_MAX]);
        let entries = listing.get_or_insert_with(|| {
            let listed = fs.read_dir(&projects);
            if listed.is_err() {
                looked = Looked::NotEverywhere;
            }
            listed
                .unwrap_or_default()
                .into_iter()
                .filter(|entry| entry.kind == EntryKind::Dir)
                .take(PROJECT_LISTING_CAP)
                .map(|entry| entry.name)
                .collect()
        });
        folders.extend(
            entries
                .iter()
                .filter(|entry| entry.to_string_lossy().starts_with(&prefix))
                .map(|entry| projects.join(entry)),
        );
    }
    folders.retain(|folder| may_be_folder(fs, folder, &mut looked));
    for folder in &mut folders {
        folder.push("memory");
    }
    (folders, looked)
}

/// `path` with the home folder shown as `~`.
pub(crate) fn shown_path(path: &Path, home: Option<&Path>) -> String {
    match home.and_then(|home| path.strip_prefix(home).ok()) {
        Some(rest) if rest.as_os_str().is_empty() => String::from("~"),
        Some(rest) => format!("~/{}", rest.to_string_lossy()),
        None => path.to_string_lossy().into_owned(),
    }
}

/// The folder a `MemoryFolder` names, its `~` expanded again.
pub fn folder_path(folder: &MemoryFolder) -> PathBuf {
    expand_shown(&folder.path, machine_calls::home::home_folder().as_deref())
}

pub(crate) fn expand_shown(path: &str, home: Option<&Path>) -> PathBuf {
    match (path, home) {
        ("~", Some(home)) => home.to_path_buf(),
        (rest, Some(home)) if rest.starts_with("~/") => home.join(&rest[2..]),
        (path, _) => PathBuf::from(path),
    }
}

/// A memory folder's facts: notes are its `.md` files beside the index; its change time is the
/// latest of the folder, the index and each note.
fn describe(
    fs: &dyn ConfigFs,
    path: &Path,
    home: Option<&Path>,
) -> Result<Option<MemoryFolder>, Reason> {
    let meta = match fs.metadata(path) {
        Ok(meta) => meta,
        Err(Reason::NotFound) => return Ok(None),
        Err(reason) => return Err(reason),
    };
    if meta.kind != EntryKind::Dir {
        return Ok(None);
    }
    let mut changed_at_ms = meta.modified_at_ms;
    let mut notes = 0_u32;
    for entry in fs.read_dir(path)? {
        let name = entry.name.to_string_lossy();
        if entry.kind != EntryKind::File || !name.to_ascii_lowercase().ends_with(".md") {
            continue;
        }
        if !name.eq_ignore_ascii_case(MEMORY_INDEX) {
            notes += 1;
        }
        if let Ok(file) = fs.metadata(&path.join(&entry.name)) {
            changed_at_ms = changed_at_ms.max(file.modified_at_ms);
        }
    }
    let shown = shown_path(path, home);
    Ok(Some(MemoryFolder {
        id: index::sha256_hex(path.as_os_str().as_encoded_bytes())[..16].to_owned(),
        path: shown,
        notes,
        changed_at_ms: Some(changed_at_ms),
        chosen: false,
    }))
}

pub(crate) fn discover_in(
    fs: &dyn ConfigFs,
    config_home: &Path,
    repo_root: &Path,
    machine: &Machine,
) -> Discovered {
    // A linked config home is read and written at its real path; below it no link is followed.
    let config_home =
        confined_files::verbatim::canonicalize(config_home).unwrap_or_else(|_| config_home.into());
    let (candidates, looked) = match auto_memory_directory(fs, &config_home, machine) {
        Some(folder) => (vec![folder], Looked::Everywhere),
        None => default_folders(fs, &config_home, repo_root),
    };
    let mut found = Discovered {
        looked,
        ..Discovered::default()
    };
    for candidate in candidates {
        match describe(fs, &candidate, machine.home.as_deref()) {
            Ok(Some(folder)) if !found.folders.iter().any(|known| known.id == folder.id) => {
                found.folders.push(folder);
            }
            Ok(_) | Err(Reason::NotFound) => {}
            Err(reason) => {
                found.refused = found.refused.or(Some(reason));
                found.looked = Looked::NotEverywhere;
            }
        }
    }
    found
}
