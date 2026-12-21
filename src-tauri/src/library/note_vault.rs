//! A note vault (an Obsidian vault) brought into the open folder as raw sources under
//! `sources/obsidian/<vault>/`. Rust remembers the one vault the person picked or dropped, walks it
//! under note rules and offers its files; the page sends back only those offers. The vault is
//! opened to read, never written.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use crate::canonical_root;

use super::discovery_rules::{DISCOVERY_MAX_DEPTH, SkipReason};
use super::dropped::{SkippedCounts, SkippedFile};
use super::file_hashing::{copy_hashing, hash_path};
use super::import_destination::{
    SOURCES_DIR, refuse_linked_folder, safe_source_file_name, split_destination,
};
use super::source_offer::{
    SourceOffer, forget_source_offers, open_offered_file, remember_source_offer,
};

mod walk;

use walk::{VaultWalk, WalkLimits, walk_vault};

/// The folder under `sources/` every note vault's copy lands in, one folder per vault. On-disk
/// data the person reads, so it names the app the notes came from.
pub(crate) const NOTE_VAULT_SOURCES_FOLDER: &str = "obsidian";

/// Where the folder panel starts on macOS: iCloud Drive's Obsidian folder. It is never
/// looked at first; the panel falls back by itself when it is absent.
#[cfg(target_os = "macos")]
const ICLOUD_NOTE_VAULTS: &str = "Library/Mobile Documents/iCloud~md~obsidian/Documents";

/// The vault the person chose, as the page may name it back.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct NoteVaultPick {
    /// The string a scan sends back; only the vault Rust remembers answers to it.
    pub vault_key: String,
    /// The vault folder's own name, which its copy folder takes.
    pub name: String,
}

/// A note against its copy at the same path under the landing folder.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum NoteVaultChange {
    /// No copy yet.
    New,
    /// The copy holds other bytes, or the note could not be read to tell.
    Changed,
    Same,
}

#[derive(Clone, Debug, serde::Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct NoteVaultFile {
    /// The offer the page sends back to copy this file.
    pub path: String,
    /// Where the copy lands under `sources/`: `obsidian/<vault>/…`.
    pub relative_path: String,
    #[cfg_attr(test, ts(type = "number"))]
    pub size: u64,
    pub change: NoteVaultChange,
}

/// The notes at the top of the vault (`folder` null) or under one first-level folder.
#[derive(Clone, Debug, serde::Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct NoteVaultRow {
    pub folder: Option<String>,
    /// A copy of one of its files is already there, so a second bring starts with it ticked.
    pub brought_before: bool,
    pub files: Vec<NoteVaultFile>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum NoteVaultScanState {
    Ready,
    /// Nothing to copy and nothing waiting in iCloud.
    Empty,
    /// The vault is, or holds, the folder Atlas has open; nothing was walked.
    HoldsOpenFolder,
}

#[derive(Clone, Debug, serde::Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct NoteVaultScanProgress {
    /// Files met so far, copyable or not.
    pub files: usize,
}

#[derive(Clone, Debug, serde::Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct NoteVaultScan {
    /// The vault folder's name.
    pub vault: String,
    /// `sources/obsidian/<vault>`, relative to the open folder.
    pub landing: String,
    pub state: NoteVaultScanState,
    /// A `.git` entry sits in the open folder or a folder above it.
    pub in_git_work_tree: bool,
    /// The landing folder already exists.
    pub brought_before: bool,
    /// Top-level notes first, then first-level folders by lowercase name; a row with nothing
    /// to copy is left out.
    pub rows: Vec<NoteVaultRow>,
    /// Files in the landing folder no longer in the vault; they stay.
    pub gone: usize,
    /// iCloud placeholders and files whose bytes are not on this Mac, counted and never opened.
    pub icloud_only: usize,
    /// The first 1,000 files not copied; `skippedCounts` counts them all.
    #[cfg_attr(test, ts(inline))]
    pub skipped: Vec<SkippedFile>,
    #[cfg_attr(test, ts(inline))]
    pub skipped_counts: SkippedCounts,
    /// The walk stopped at 20,000 files or 200,000 entries.
    pub truncated: bool,
}

#[derive(Clone)]
struct RememberedVault {
    key: String,
    canonical: PathBuf,
    name: String,
}

/// The one vault a scan may walk; the next pick or vault drop replaces it.
fn remembered_vault() -> &'static Mutex<Option<RememberedVault>> {
    static VAULT: OnceLock<Mutex<Option<RememberedVault>>> = OnceLock::new();
    VAULT.get_or_init(|| Mutex::new(None))
}

/// Remembers `folder` as the vault to scan. `None` for a folder that is gone, or whose name
/// cannot name its copy folder.
pub(crate) fn remember_note_vault(folder: &Path) -> Option<NoteVaultPick> {
    let canonical = crate::verbatim::canonicalize(folder).ok()?;
    if !fs::metadata(&canonical).ok()?.is_dir() {
        return None;
    }
    let name = canonical.file_name()?.to_str()?.to_string();
    safe_source_file_name(&name)?;
    let key = canonical.to_str()?.to_string();
    let pick = NoteVaultPick {
        vault_key: key.clone(),
        name: name.clone(),
    };
    *remembered_vault()
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner) = Some(RememberedVault {
        key,
        canonical,
        name,
    });
    Some(pick)
}

#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
/// Not `async`: `NSOpenPanel` must run on the macOS main thread. Cancelling answers `null`.
#[tauri::command]
pub fn pick_note_vault(dialog_title: String) -> Option<NoteVaultPick> {
    let dialog = rfd::FileDialog::new().set_title(&dialog_title);
    #[cfg(target_os = "macos")]
    let dialog = match crate::home::home_folder() {
        Some(home) => dialog.set_directory(home.join(ICLOUD_NOTE_VAULTS)),
        None => dialog,
    };
    remember_note_vault(&dialog.pick_folder()?)
}

/// Numbers each scan; only the newest may leave offers.
static LATEST_SCAN: AtomicU64 = AtomicU64::new(0);

fn running_scans() -> &'static Mutex<std::collections::HashMap<String, Arc<AtomicBool>>> {
    static SCANS: OnceLock<Mutex<std::collections::HashMap<String, Arc<AtomicBool>>>> =
        OnceLock::new();
    SCANS.get_or_init(|| Mutex::new(std::collections::HashMap::new()))
}

fn last_scan_keys() -> &'static Mutex<Vec<String>> {
    static LAST: OnceLock<Mutex<Vec<String>>> = OnceLock::new();
    LAST.get_or_init(|| Mutex::new(Vec::new()))
}

/// A 20,000-file walk sends about this many updates a second, not one per file.
const PROGRESS_INTERVAL: std::time::Duration = std::time::Duration::from_millis(100);

#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
/// Walks the remembered vault for the open folder at `root_path` and offers what a bring may
/// copy. Off the main thread, so the confirm's Back stays live.
#[tauri::command(async)]
pub fn scan_note_vault(
    root_path: String,
    vault_key: String,
    scan_id: String,
    progress: tauri::ipc::Channel<NoteVaultScanProgress>,
) -> Result<NoteVaultScan, String> {
    crate::blocking::in_place(|| {
        let last_sent = std::cell::Cell::new(None::<std::time::Instant>);
        let report = |files: usize| {
            let now = std::time::Instant::now();
            if last_sent
                .get()
                .is_some_and(|at| now.duration_since(at) < PROGRESS_INTERVAL)
            {
                return;
            }
            last_sent.set(Some(now));
            let _ = progress.send(NoteVaultScanProgress { files });
        };
        scan_remembered_vault(&root_path, &vault_key, &scan_id, &report)
    })
}

#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
/// Stops the scan `scan_id` before its next entry; `false` when no such scan runs.
#[tauri::command]
pub fn stop_note_vault_scan(scan_id: String) -> bool {
    running_scans()
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .get(&scan_id)
        .map(|stop| stop.store(true, Ordering::Relaxed))
        .is_some()
}

pub(crate) fn scan_remembered_vault(
    root_path: &str,
    vault_key: &str,
    scan_id: &str,
    progress: &dyn Fn(usize),
) -> Result<NoteVaultScan, String> {
    let vault = remembered_vault()
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .clone()
        .filter(|vault| vault.key == vault_key)
        .ok_or_else(|| String::from("note-vault-not-offered"))?;
    let root = canonical_root(root_path)?;
    let scan = LATEST_SCAN.fetch_add(1, Ordering::SeqCst) + 1;
    let stop = Arc::new(AtomicBool::new(false));
    running_scans()
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .insert(scan_id.to_string(), stop.clone());
    let key_prefix = format!("note-vault:{scan_id}:");
    let outcome = scan_vault(&root, &vault, &key_prefix, &stop, progress);
    running_scans()
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .remove(scan_id);
    let (report, offers) = outcome.ok_or_else(|| String::from("note-vault-scan-stopped"))?;
    let mut last = last_scan_keys()
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if LATEST_SCAN.load(Ordering::SeqCst) != scan {
        return Err("note-vault-scan-stopped".into());
    }
    let keys: Vec<String> = offers.iter().map(|(key, _)| key.clone()).collect();
    forget_source_offers(&std::mem::replace(&mut *last, keys));
    for (key, offer) in offers {
        remember_source_offer(key, offer);
    }
    Ok(report)
}

type Offers = Vec<(String, SourceOffer)>;

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// The scan and the offers it makes, or `None` when it was stopped. Each offer's key starts with
/// `key_prefix`, so a Find-documents or drop offer of the same file, keyed by its bare path, never
/// takes a vault offer's place, nor a vault offer its.
fn scan_vault(
    root: &Path,
    vault: &RememberedVault,
    key_prefix: &str,
    stop: &AtomicBool,
    progress: &dyn Fn(usize),
) -> Option<(NoteVaultScan, Offers)> {
    let landing_name = safe_source_file_name(&vault.name).unwrap_or_else(|| vault.name.clone());
    let landing_within = format!("{NOTE_VAULT_SOURCES_FOLDER}/{landing_name}");
    let landing = root.join(SOURCES_DIR).join(&landing_within);
    // A link or a file at `sources/`, `sources/obsidian/` or the copy folder would lead the
    // comparison outside the open folder; then nothing there counts as a copy, and the copy
    // itself refuses the path and says so.
    let sources = root.join(SOURCES_DIR);
    let comparable = [
        sources.as_path(),
        &sources.join(NOTE_VAULT_SOURCES_FOLDER),
        &landing,
    ]
    .into_iter()
    .all(|folder| refuse_linked_folder(folder).is_ok());
    let mut report = NoteVaultScan {
        vault: vault.name.clone(),
        landing: format!("{SOURCES_DIR}/{landing_within}"),
        state: NoteVaultScanState::HoldsOpenFolder,
        in_git_work_tree: root
            .ancestors()
            .any(|folder| fs::symlink_metadata(folder.join(".git")).is_ok()),
        brought_before: comparable
            && fs::symlink_metadata(&landing).is_ok_and(|metadata| metadata.is_dir()),
        rows: Vec::new(),
        gone: 0,
        icloud_only: 0,
        skipped: Vec::new(),
        skipped_counts: SkippedCounts::default(),
        truncated: false,
    };
    if crate::vault::grants::holds_a_vault_root(&vault.canonical) {
        return Some((report, Vec::new()));
    }
    let mut walk = walk_vault(
        &vault.canonical,
        &WalkLimits {
            landing: &landing,
            stop,
            progress,
        },
    );
    if walk.stopped {
        return None;
    }
    let mut rows: BTreeMap<Option<(String, String)>, NoteVaultRow> = BTreeMap::new();
    let mut offers = Vec::with_capacity(walk.files.len());
    let mut destinations = Vec::with_capacity(walk.files.len());
    for file in std::mem::take(&mut walk.files) {
        let relative = format!("{landing_within}/{}", file.within);
        match split_destination(&relative) {
            Some(destination) => destinations.push((file, relative, destination)),
            None => walk.skip(file.within, SkipReason::NotDocument),
        }
    }
    // Names that lose a leading dot or space can meet at one copy path (`Note.md`, ` Note.md`);
    // the file whose name lands unchanged takes it, and the other is not copied, so the two never
    // replace each other bring after bring.
    let unchanged = |relative: &str, (folders, name): &(Vec<String>, String)| {
        folders
            .iter()
            .chain(std::iter::once(name))
            .eq(relative.split('/'))
    };
    destinations.sort_by_cached_key(|(file, relative, destination)| {
        (!unchanged(relative, destination), file.within.clone())
    });
    let mut taken = std::collections::HashSet::new();
    for (file, relative, (folders, name)) in destinations {
        let Some(offer) = SourceOffer::of_note_vault_file(file.path.clone(), relative.clone())
        else {
            continue;
        };
        // Where the copy lands, should a name lose a leading dot or space on the way.
        let landed = folders
            .iter()
            .chain(std::iter::once(&name))
            .fold(root.join(SOURCES_DIR), |path, segment| path.join(segment));
        if !taken.insert(landed.clone()) {
            walk.skip(file.within, SkipReason::NotDocument);
            continue;
        }
        if let Ok(below) = landed.strip_prefix(&landing) {
            walk.present
                .insert(below.to_string_lossy().replace('\\', "/"));
        }
        let change = if comparable {
            change_against_copy(&landing, &landed, &offer)
        } else {
            NoteVaultChange::New
        };
        let folder = file
            .within
            .split_once('/')
            .map(|(folder, _)| (folder.to_lowercase(), folder.to_string()));
        let row = rows
            .entry(folder)
            .or_insert_with_key(|folder| NoteVaultRow {
                folder: folder.as_ref().map(|(_, name)| name.clone()),
                brought_before: false,
                files: Vec::new(),
            });
        row.brought_before |= change != NoteVaultChange::New;
        let key = format!("{key_prefix}{}", file.path.to_string_lossy());
        row.files.push(NoteVaultFile {
            path: key.clone(),
            relative_path: relative,
            size: offer.length(),
            change,
        });
        offers.push((key, offer));
    }
    report.rows = rows
        .into_values()
        .map(|mut row| {
            row.files
                .sort_by(|a, b| a.relative_path.cmp(&b.relative_path));
            row
        })
        .collect();
    // A capped walk did not see every note, so it cannot say which copies are gone.
    if !walk.truncated && report.brought_before {
        report.gone = copies_gone_from(&landing, &vault.canonical, &walk);
    }
    report.state = if report.rows.is_empty() && walk.icloud_only == 0 {
        NoteVaultScanState::Empty
    } else {
        NoteVaultScanState::Ready
    };
    report.icloud_only = walk.icloud_only;
    report.skipped = walk.skipped;
    report.skipped_counts = walk.skipped_counts;
    report.truncated = walk.truncated;
    Some((report, offers))
}

/// The note against its copy at `landed`. A note that cannot be read to compare is `changed`,
/// so the copy step says why it failed. Only a path that is absent, or has a file where a folder
/// on its way should be, holds no copy: any other failure to look is `changed`, never `new`. A
/// copy reached through a linked folder below `landing` is never read: `changed`, and the copy
/// refuses the link.
fn change_against_copy(landing: &Path, landed: &Path, offer: &SourceOffer) -> NoteVaultChange {
    match fs::symlink_metadata(landed) {
        Err(error)
            if matches!(
                error.kind(),
                std::io::ErrorKind::NotFound | std::io::ErrorKind::NotADirectory
            ) =>
        {
            NoteVaultChange::New
        }
        Ok(copy) if copy.is_file() && copy.len() == offer.length() => {
            if linked_folder_between(landing, landed) {
                return NoteVaultChange::Changed;
            }
            let note = open_offered_file(offer).ok().and_then(|mut file| {
                copy_hashing(&mut file, &mut std::io::sink())
                    .ok()
                    .map(|(hash, _)| hash)
            });
            match (note, hash_path(landed)) {
                (Some(note), Ok(copy)) if note == copy => NoteVaultChange::Same,
                _ => NoteVaultChange::Changed,
            }
        }
        _ => NoteVaultChange::Changed,
    }
}

/// A folder below `landing` on the way to `landed` is a link.
fn linked_folder_between(landing: &Path, landed: &Path) -> bool {
    landed.starts_with(landing)
        && landed
            .ancestors()
            .skip(1)
            .take_while(|folder| *folder != landing)
            .any(|folder| fs::symlink_metadata(folder).is_ok_and(|kind| kind.is_symlink()))
}

/// Regular files in the copy folder whose path the vault no longer holds. Links are not
/// followed and dot entries are not the vault's. A path the walk did not meet by its bytes is
/// looked up in the vault, so a folder renamed only in letter case, or a name whose Unicode
/// form the disk changed, is found where a file system that folds them finds it.
fn copies_gone_from(landing: &Path, vault: &Path, walk: &VaultWalk) -> usize {
    let mut gone = 0;
    let mut folders = vec![(landing.to_path_buf(), String::new(), 0)];
    while let Some((folder, within, depth)) = folders.pop() {
        let Ok(entries) = fs::read_dir(&folder) else {
            continue;
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') {
                continue;
            }
            let below = if within.is_empty() {
                name
            } else {
                format!("{within}/{name}")
            };
            match entry.file_type() {
                Ok(kind) if kind.is_dir() && depth < DISCOVERY_MAX_DEPTH => {
                    folders.push((entry.path(), below, depth + 1));
                }
                Ok(kind) if kind.is_file() && !walk.present.contains(&below) => {
                    let in_vault = entry
                        .path()
                        .strip_prefix(landing)
                        .is_ok_and(|path| fs::symlink_metadata(vault.join(path)).is_ok());
                    if !in_vault {
                        gone += 1;
                    }
                }
                _ => {}
            }
        }
    }
    gone
}

#[cfg(test)]
#[path = "note_vault/bindings_tests.rs"]
mod bindings_tests;

#[cfg(test)]
#[path = "note_vault/tests.rs"]
mod tests;
