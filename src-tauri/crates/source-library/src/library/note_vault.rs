//! A note vault (an Obsidian vault) brought into the open folder as raw sources under
//! `sources/obsidian/<vault>/`. Rust remembers the one vault the person picked or dropped, walks it
//! under note rules and offers its files; the page sends back only those offers. The vault is
//! opened to read, never written.

use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use confined_files::composed_name;

use granted_vault::GrantedVault;

use super::discovery_rules::SkipReason;
use super::dropped::{SkippedCounts, SkippedFile};
use super::import_destination::{SOURCES_DIR, safe_source_file_name, split_destination};
use super::source_offer::{SourceOffer, forget_source_offers, remember_source_offer};

mod copies_record;
mod copy_folder;
mod walk;

use copies_record::NoteVaultBring;
pub(crate) use copies_record::{BroughtCopies, NoteVaultCopy};
use copy_folder::{Comparison, CopyFolder, Note, Standing};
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
    /// The copy is as Atlas wrote it and the note now holds other bytes, or one of the two could
    /// not be read to tell.
    Changed,
    /// Nothing to bring: the copy holds the note's bytes, or was edited here while the note stayed
    /// as Atlas last brought it.
    Same,
    /// Both sides changed since the last bring. The copy may hold the person's words, so no bring
    /// replaces it.
    Edited,
    /// The copy differs and nothing says who changed which: Atlas has no record of writing it. It
    /// may hold somebody's words, so a bring replaces it only through `replace_path`.
    Unrecorded,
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
    /// The offer that puts the note over an `unrecorded` copy as the scan saw it. The page sends it
    /// only where the person chose the vault's version; `null` for every other change.
    pub replace_path: Option<String>,
}

/// The notes at the top of the vault (`folder` null) or under one first-level folder.
#[derive(Clone, Debug, serde::Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct NoteVaultRow {
    pub folder: Option<String>,
    /// A copy of one of its files is already there, so a second bring starts with it ticked.
    /// Never in a folder only recognised by its bytes: the person then ticks anew.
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
    /// Nothing to copy was found, but the vault or a part of it was not looked into.
    Unreadable,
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

#[expect(
    clippy::struct_excessive_bools,
    reason = "each is a separate fact the confirm says, in the shape the page reads"
)]
#[derive(Clone, Debug, serde::Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct NoteVaultScan {
    /// The vault folder's name.
    pub vault: String,
    /// `sources/obsidian/<vault>`, relative to the open folder; `<vault> (2)` when another
    /// vault's copies hold that name.
    pub landing: String,
    pub state: NoteVaultScanState,
    /// A `.git` entry sits in the open folder or a folder above it.
    pub in_git_work_tree: bool,
    /// The landing folder holds this vault's earlier copies.
    pub brought_before: bool,
    /// Top-level notes first, then first-level folders by lowercase name; a row with nothing
    /// to copy is left out.
    pub rows: Vec<NoteVaultRow>,
    /// The folder with this vault's name holds copies Atlas cannot match to it, so its first copies
    /// go to a numbered folder.
    pub name_taken: bool,
    /// Files in the landing folder no longer in the vault; they stay.
    pub gone: usize,
    /// Files agents load as instructions that an earlier bring copied to the landing folder, by
    /// their paths below it. Nothing replaces or removes them.
    pub instruction_copies: Vec<String>,
    /// iCloud placeholders and files whose bytes are not on this Mac, counted and never opened.
    pub icloud_only: usize,
    /// The first 1,000 files and folders left out for each reason, a folder with a `/` at its
    /// end; `skippedCounts` counts them all.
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

impl RememberedVault {
    /// The name its copy folder takes when no other vault's copies hold it.
    fn copy_folder_name(&self) -> String {
        let name = safe_source_file_name(&self.name).unwrap_or_else(|| self.name.clone());
        composed_name(&name).into_owned()
    }
}

/// The one vault a scan may walk; the next pick or vault drop replaces it.
fn remembered_vault() -> &'static Mutex<Option<RememberedVault>> {
    static VAULT: OnceLock<Mutex<Option<RememberedVault>>> = OnceLock::new();
    VAULT.get_or_init(|| Mutex::new(None))
}

/// Remembers `folder` as the vault to scan. `None` for a folder that is gone, or whose name
/// cannot name its copy folder.
pub(crate) fn remember_note_vault(folder: &Path) -> Option<NoteVaultPick> {
    let canonical = confined_files::verbatim::canonicalize(folder).ok()?;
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
    let dialog = match machine_calls::home::home_folder() {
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
    actor_kit::blocking::in_place(|| {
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
    let root = GrantedVault::named(root_path)?;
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

/// The scan and the offers it makes, or `None` when it was stopped. Each offer's key starts with
/// `key_prefix`, so a Find-documents or drop offer of the same file, keyed by its bare path, never
/// takes a vault offer's place, nor a vault offer its.
fn scan_vault(
    root: &GrantedVault,
    vault: &RememberedVault,
    key_prefix: &str,
    stop: &AtomicBool,
    progress: &dyn Fn(usize),
) -> Option<(NoteVaultScan, Offers)> {
    let landing_of = |name: &str| format!("{SOURCES_DIR}/{NOTE_VAULT_SOURCES_FOLDER}/{name}");
    let mut report = NoteVaultScan {
        vault: vault.name.clone(),
        landing: landing_of(&vault.copy_folder_name()),
        state: NoteVaultScanState::HoldsOpenFolder,
        in_git_work_tree: root
            .ancestors()
            .any(|folder| fs::symlink_metadata(folder.join(".git")).is_ok()),
        brought_before: false,
        rows: Vec::new(),
        name_taken: false,
        gone: 0,
        instruction_copies: Vec::new(),
        icloud_only: 0,
        skipped: Vec::new(),
        skipped_counts: SkippedCounts::default(),
        truncated: false,
    };
    if granted_vault::holds_a_vault_root(&vault.canonical) {
        return Some((report, Vec::new()));
    }
    let mut walk = walk_vault(
        &vault.canonical,
        &WalkLimits {
            copies: &root.join(SOURCES_DIR).join(NOTE_VAULT_SOURCES_FOLDER),
            stop,
            progress,
        },
    );
    if walk.stopped {
        return None;
    }
    let notes = notes_with_a_place(&mut walk);
    let folder = CopyFolder::of_vault(root, vault, &notes);
    let compared = notes
        .into_iter()
        .map(|note| (folder.compare(&note), note))
        .collect();
    let (rows, offers) = offered_rows(compared, &folder, vault, key_prefix);
    report.landing = landing_of(&folder.name);
    report.brought_before = folder.holds_earlier_copies();
    report.name_taken = folder.standing == Standing::New && folder.name != vault.copy_folder_name();
    report.rows = rows;
    if report.brought_before {
        let there = folder.copies_there();
        report.instruction_copies = there.instructions();
        // A capped walk did not see every note, so it cannot say which copies are gone.
        if !walk.truncated {
            report.gone = there.gone_from(&vault.canonical, &walk);
        }
    }
    report.state = if !report.rows.is_empty() || walk.icloud_only > 0 {
        NoteVaultScanState::Ready
    } else if walk.skipped_counts.unread > 0 {
        NoteVaultScanState::Unreadable
    } else {
        NoteVaultScanState::Empty
    };
    report.icloud_only = walk.icloud_only;
    report.skipped = walk.skipped;
    report.skipped_counts = walk.skipped_counts;
    report.truncated = walk.truncated;
    Some((report, offers))
}

/// The walked files that can be copied, one to a copy path. Names that lose a leading dot or space
/// can meet at one path (`Note.md`, ` Note.md`); the file whose name lands unchanged takes it, and
/// the other is not copied, so the two never replace each other bring after bring.
fn notes_with_a_place(walk: &mut VaultWalk) -> Vec<Note> {
    let mut placed = Vec::with_capacity(walk.files.len());
    for file in std::mem::take(&mut walk.files) {
        match split_destination(&file.within) {
            Some((mut parts, name)) => {
                parts.push(name);
                placed.push((file, composed_name(&parts.join("/")).into_owned()));
            }
            None => walk.skip(file.within, SkipReason::NotDocument),
        }
    }
    placed.sort_by_cached_key(|(file, below)| {
        let lands_unchanged = *below == composed_name(&file.within);
        (!lands_unchanged, file.within.clone())
    });
    let mut taken = HashSet::new();
    let mut notes = Vec::with_capacity(placed.len());
    for (file, below) in placed {
        if !taken.insert(below.clone()) {
            walk.skip(file.within, SkipReason::NotDocument);
            continue;
        }
        walk.present.insert(below.clone());
        match SourceOffer::of_file(file.path, below.clone()) {
            Some(offer) => notes.push(Note {
                within: file.within,
                below,
                offer,
            }),
            None => walk.skip(file.within, SkipReason::Unread),
        }
    }
    notes
}

/// The rows the page shows and the offers behind them, all of one bring.
fn offered_rows(
    compared: Vec<(Comparison, Note)>,
    folder: &CopyFolder,
    vault: &RememberedVault,
    key_prefix: &str,
) -> (Vec<NoteVaultRow>, Offers) {
    let alike = compared
        .iter()
        .filter(|(comparison, _)| comparison.change == NoteVaultChange::Same)
        .filter_map(|(comparison, note)| Some((note.below.clone(), comparison.vouched.clone()?)))
        .collect();
    let bring = Arc::new(NoteVaultBring {
        vault: vault.key.clone(),
        folder: folder.name.clone(),
        recorded: folder.recorded.clone(),
        alike,
    });
    let mut rows: BTreeMap<Option<(String, String)>, NoteVaultRow> = BTreeMap::new();
    let mut offers = Vec::with_capacity(compared.len());
    for (comparison, note) in compared {
        let first_folder = note
            .within
            .split_once('/')
            .map(|(folder, _)| (folder.to_lowercase(), folder.to_string()));
        let row = rows
            .entry(first_folder)
            .or_insert_with_key(|folder| NoteVaultRow {
                folder: folder.as_ref().map(|(_, name)| name.clone()),
                brought_before: false,
                files: Vec::new(),
            });
        row.brought_before |=
            folder.standing == Standing::Ours && comparison.change != NoteVaultChange::New;
        let relative = format!(
            "{NOTE_VAULT_SOURCES_FOLDER}/{}/{}",
            folder.name, note.within
        );
        let canonical = note.offer.canonical.to_string_lossy();
        let key = format!("{key_prefix}{canonical}");
        let replace_key = comparison
            .unrecorded
            .as_ref()
            .map(|_| format!("{key_prefix}replace:{canonical}"));
        row.files.push(NoteVaultFile {
            path: key.clone(),
            relative_path: relative.clone(),
            size: note.offer.length(),
            change: comparison.change,
            replace_path: replace_key.clone(),
        });
        let copy = NoteVaultCopy {
            bring: bring.clone(),
            below: note.below,
            replaces: comparison.vouched,
        };
        if let Some(replace_key) = replace_key {
            let over = NoteVaultCopy {
                replaces: comparison.unrecorded,
                ..copy.clone()
            };
            let offer = note.offer.clone();
            offers.push((
                replace_key,
                offer.into_note_vault_copy(relative.clone(), over),
            ));
        }
        offers.push((key, note.offer.into_note_vault_copy(relative, copy)));
    }
    let rows = rows
        .into_values()
        .map(|mut row| {
            row.files
                .sort_by(|a, b| a.relative_path.cmp(&b.relative_path));
            row
        })
        .collect();
    (rows, offers)
}

#[cfg(test)]
#[path = "note_vault/bindings_tests.rs"]
mod bindings_tests;

#[cfg(test)]
#[path = "note_vault/tests.rs"]
mod tests;
