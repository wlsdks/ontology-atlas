//! Walks a note vault under note rules: every note and allow-listed document whatever its size,
//! no folder pruned, no notice refused. A dot entry (`.obsidian/`, `.trash/`) is never opened, and
//! a file whose bytes are only in the cloud (iCloud on macOS, a cloud-files placeholder such as
//! OneDrive's on Windows) is counted, never opened, since opening it would start a download.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use super::super::discovery_rules::{
    DISCOVERY_MAX_DEPTH, SkipReason, discovery_skip_reason, lower_extension,
};
use super::super::dropped::{SkippedCounts, SkippedFile};

/// The caps a dropped folder has: files listed, entries visited, names in the skipped list.
const NOTE_VAULT_MAX_FILES: usize = 20_000;
const NOTE_VAULT_MAX_VISITED: usize = 200_000;
const NOTE_VAULT_SKIPPED_NAMES: usize = 1_000;

/// The one rule for a vault file's name: a secret-looking name is refused, an allow-listed
/// document (Markdown included) is taken at any size, anything else is not a document.
pub(super) fn note_rule(name: &str) -> Option<SkipReason> {
    if discovery_skip_reason(name) == Some(SkipReason::SecretName) {
        return Some(SkipReason::SecretName);
    }
    // A neutral stem leaves only the extension allow-list for the discovery rule to judge.
    let extension = lower_extension(name);
    discovery_skip_reason(&format!("note.{extension}")).map(|_| SkipReason::NotDocument)
}

/// `.Name.md.icloud`, the name iCloud Drive leaves for a file it has not downloaded.
fn icloud_placeholder_of(name: &str) -> Option<&str> {
    name.strip_prefix('.')?
        .strip_suffix(".icloud")
        .filter(|real| !real.is_empty())
}

/// `SF_DATALESS` from `<sys/stat.h>`: the file's bytes are in the cloud, not on this disk.
#[cfg(target_os = "macos")]
const SF_DATALESS: u32 = 0x4000_0000;

/// Read from the entry's `lstat`, so the file itself is never opened.
#[cfg(target_os = "macos")]
fn only_in_the_cloud(metadata: &fs::Metadata) -> bool {
    use std::os::macos::fs::MetadataExt;
    metadata.st_flags() & SF_DATALESS != 0
}

/// Windows marks a cloud-files placeholder whose bytes are not on this disk: offline, or recalled
/// from the cloud when opened or read. The attributes come from the directory listing, so the
/// file itself is never opened.
#[cfg(windows)]
fn only_in_the_cloud(metadata: &fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const FILE_ATTRIBUTE_OFFLINE: u32 = 0x0000_1000;
    const FILE_ATTRIBUTE_RECALL_ON_OPEN: u32 = 0x0004_0000;
    const FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS: u32 = 0x0040_0000;
    metadata.file_attributes()
        & (FILE_ATTRIBUTE_OFFLINE
            | FILE_ATTRIBUTE_RECALL_ON_OPEN
            | FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS)
        != 0
}

#[cfg(not(any(target_os = "macos", windows)))]
fn only_in_the_cloud(_metadata: &fs::Metadata) -> bool {
    false
}

/// A file the vault holds and the rules take.
pub(super) struct WalkedFile {
    pub(super) path: PathBuf,
    /// `/`-joined below the vault folder, its bytes as the file system gave them.
    pub(super) within: String,
}

#[derive(Default)]
pub(super) struct VaultWalk {
    pub(super) files: Vec<WalkedFile>,
    /// Every path below the vault the walk met as a file, taken or not, and the real names of
    /// iCloud placeholders: a copy of any of these is not gone from the vault.
    pub(super) present: HashSet<String>,
    pub(super) skipped: Vec<SkippedFile>,
    pub(super) skipped_counts: SkippedCounts,
    pub(super) icloud_only: usize,
    pub(super) truncated: bool,
    pub(super) stopped: bool,
    /// Files met, for the progress line.
    pub(super) met: usize,
    visited: usize,
}

impl VaultWalk {
    pub(super) fn skip(&mut self, within: String, reason: SkipReason) {
        let counts = &mut self.skipped_counts;
        match reason {
            SkipReason::SecretName => counts.secret_name += 1,
            SkipReason::Licence => counts.licence += 1,
            SkipReason::NotDocument => counts.not_document += 1,
        }
        if self.skipped.len() < NOTE_VAULT_SKIPPED_NAMES {
            self.skipped.push(SkippedFile {
                relative_path: within,
                reason,
            });
        }
    }
}

pub(super) struct WalkLimits<'a> {
    /// A folder never descended into: the vault's own copy, should the vault hold it.
    pub(super) landing: &'a Path,
    pub(super) stop: &'a AtomicBool,
    pub(super) progress: &'a dyn Fn(usize),
}

pub(super) fn walk_vault(vault: &Path, limits: &WalkLimits) -> VaultWalk {
    let mut walk = VaultWalk::default();
    walk_folder(vault, "", 0, limits, &mut walk);
    walk
}

/// Links are never followed; a name that is not UTF-8 is not copied, since its copy could not
/// keep the name's bytes.
fn walk_folder(
    directory: &Path,
    within: &str,
    depth: usize,
    limits: &WalkLimits,
    walk: &mut VaultWalk,
) {
    if depth > DISCOVERY_MAX_DEPTH || walk.truncated || walk.stopped {
        return;
    }
    if directory == limits.landing {
        return;
    }
    let Ok(entries) = fs::read_dir(directory) else {
        return;
    };
    for entry in entries.flatten() {
        if limits.stop.load(Ordering::Relaxed) {
            walk.stopped = true;
            return;
        }
        walk.visited += 1;
        if walk.visited > NOTE_VAULT_MAX_VISITED {
            walk.truncated = true;
            return;
        }
        let os_name = entry.file_name();
        let lossy = os_name.to_string_lossy();
        let below = |name: &str| {
            if within.is_empty() {
                name.to_string()
            } else {
                format!("{within}/{name}")
            }
        };
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }
        if file_type.is_dir() {
            if lossy.starts_with('.') {
                continue;
            }
            match os_name.to_str() {
                Some(name) => walk_folder(&entry.path(), &below(name), depth + 1, limits, walk),
                None => walk.skip(below(&lossy), SkipReason::NotDocument),
            }
            if walk.truncated || walk.stopped {
                return;
            }
            continue;
        }
        if !file_type.is_file() {
            continue;
        }
        walk.met += 1;
        (limits.progress)(walk.met);
        let Some(name) = os_name.to_str() else {
            walk.skip(below(&lossy), SkipReason::NotDocument);
            continue;
        };
        if name.starts_with('.') {
            match icloud_placeholder_of(name) {
                Some(real) => {
                    walk.present.insert(below(real));
                    match note_rule(real) {
                        None => walk.icloud_only += 1,
                        Some(reason) => walk.skip(below(real), reason),
                    }
                }
                // A dot file is system furniture (`.DS_Store`) unless its name reads as a secret.
                None if note_rule(name) == Some(SkipReason::SecretName) => {
                    walk.skip(below(name), SkipReason::SecretName);
                }
                None => {}
            }
            continue;
        }
        walk.present.insert(below(name));
        if let Some(reason) = note_rule(name) {
            walk.skip(below(name), reason);
            continue;
        }
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        if only_in_the_cloud(&metadata) {
            walk.icloud_only += 1;
            continue;
        }
        if walk.files.len() >= NOTE_VAULT_MAX_FILES {
            walk.truncated = true;
            return;
        }
        walk.files.push(WalkedFile {
            path: entry.path(),
            within: below(name),
        });
    }
}
