//! Walks a note vault under note rules: every note and allow-listed document whatever its size,
//! no folder pruned but one named like a secret, no notice refused. What it does not look into it
//! counts and names. A dot entry (`.obsidian/`, `.trash/`) is never opened, and a file whose bytes are only in the cloud (iCloud on macOS, a cloud-files placeholder such as
//! OneDrive's on Windows) is counted, never opened, since opening it would start a download.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use ::confined_files::{composed_name, names_agent_instructions};

use super::super::discovery_rules::{
    DISCOVERY_MAX_DEPTH, SkipReason, discovery_skip_reason, lower_extension,
};
use super::super::dropped::{SkippedCounts, SkippedFile};
use super::super::import_destination::safe_source_file_name;

/// The caps a dropped folder has: files listed, entries visited, names in the skipped list. The
/// names are capped for each reason, so a folder of images never crowds out a folder left out for
/// its name.
const NOTE_VAULT_MAX_FILES: usize = 20_000;
const NOTE_VAULT_MAX_VISITED: usize = 200_000;
const NOTE_VAULT_SKIPPED_NAMES: usize = 1_000;

/// The one rule for a vault file's name: a secret-looking name is refused, and so is one a coding
/// agent would load as its instructions once copied; an allow-listed document (Markdown included)
/// is taken at any size, anything else is not a document.
pub(super) fn note_rule(name: &str) -> Option<SkipReason> {
    if names_a_secret(name) {
        return Some(SkipReason::SecretName);
    }
    let extension = lower_extension(name);
    // Judged as the copy would be named, which loses a leading space.
    let landed = safe_source_file_name(name);
    let stem = landed.as_deref().and_then(|name| name.rsplit_once('.'));
    if extension == "md" && stem.is_some_and(|(stem, _)| names_agent_instructions(stem)) {
        return Some(SkipReason::AgentInstructions);
    }
    // A neutral stem leaves only the extension allow-list for the discovery rule to judge.
    discovery_skip_reason(&format!("note.{extension}")).map(|_| SkipReason::NotDocument)
}

/// The rule for a file's name and a folder's alike: `Passwords/` keeps what `passwords.md` does.
fn names_a_secret(name: &str) -> bool {
    discovery_skip_reason(name) == Some(SkipReason::SecretName)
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
    /// Paths below the vault not looked into, the vault itself being the empty one.
    unread: Vec<String>,
}

impl VaultWalk {
    /// A folder left out is named with a `/` at its end.
    pub(super) fn skip(&mut self, within: String, reason: SkipReason) {
        if self.skipped_counts.add(reason) <= NOTE_VAULT_SKIPPED_NAMES {
            self.skipped.push(SkippedFile {
                relative_path: within,
                reason,
            });
        }
    }

    /// Counts what is at `within` as not looked into; the vault itself has no name below it.
    fn leave_unread(&mut self, within: &str, shown: String) {
        self.unread.push(within.to_string());
        if within.is_empty() {
            self.skipped_counts.add(SkipReason::Unread);
        } else {
            self.skip(shown, SkipReason::Unread);
        }
    }

    /// `below` lies in a folder the walk did not look into, so it may still be there.
    pub(super) fn may_still_hold(&self, below: &str) -> bool {
        self.unread.iter().any(|unread| {
            unread.is_empty()
                || below
                    .strip_prefix(&*composed_name(unread))
                    .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
        })
    }
}

pub(super) struct WalkLimits<'a> {
    /// A folder never descended into: every vault's copies, should this vault hold them.
    pub(super) copies: &'a Path,
    pub(super) stop: &'a AtomicBool,
    pub(super) progress: &'a dyn Fn(usize),
}

pub(super) fn walk_vault(vault: &Path, limits: &WalkLimits) -> VaultWalk {
    let mut walk = VaultWalk::default();
    walk_folder(vault, "", 0, limits, &mut walk);
    walk
}

fn joined(within: &str, name: &str) -> String {
    if within.is_empty() {
        name.to_string()
    } else {
        format!("{within}/{name}")
    }
}

/// A link is counted, never followed. So is a folder that cannot be listed or lies too deep: what
/// it holds is unknown, not nothing.
fn walk_folder(
    directory: &Path,
    within: &str,
    depth: usize,
    limits: &WalkLimits,
    walk: &mut VaultWalk,
) {
    if directory.starts_with(limits.copies) {
        return;
    }
    let entries = if depth > DISCOVERY_MAX_DEPTH {
        None
    } else {
        fs::read_dir(directory).ok()
    };
    let Some(entries) = entries else {
        walk.leave_unread(within, format!("{within}/"));
        return;
    };
    let mut cut_short = false;
    for entry in entries {
        if limits.stop.load(Ordering::Relaxed) {
            walk.stopped = true;
            return;
        }
        walk.visited += 1;
        if walk.visited > NOTE_VAULT_MAX_VISITED {
            walk.truncated = true;
            return;
        }
        match entry {
            Ok(entry) => walk_entry(&entry, within, depth, limits, walk),
            Err(_) => cut_short = true,
        }
        if walk.truncated || walk.stopped {
            return;
        }
    }
    if cut_short {
        walk.leave_unread(within, format!("{within}/"));
    }
}

/// A name that is not UTF-8 is not copied, since its copy could not keep the name's bytes.
fn walk_entry(
    entry: &fs::DirEntry,
    within: &str,
    depth: usize,
    limits: &WalkLimits,
    walk: &mut VaultWalk,
) {
    let os_name = entry.file_name();
    let lossy = os_name.to_string_lossy();
    let below = joined(within, &lossy);
    let file_type = entry.file_type();
    let is_file = file_type.as_ref().is_ok_and(fs::FileType::is_file);
    // A dot entry is system furniture; only a dot file is looked at below, for its name alone.
    if lossy.starts_with('.') && !is_file {
        return;
    }
    let Ok(file_type) = file_type else {
        walk.leave_unread(&below, below.clone());
        return;
    };
    if file_type.is_symlink() {
        walk.leave_unread(&below, below.clone());
    } else if file_type.is_dir() {
        if os_name.to_str().is_none() {
            walk.skip(below, SkipReason::NotDocument);
        } else if names_a_secret(&lossy) {
            walk.skip(format!("{below}/"), SkipReason::SecretName);
        } else {
            walk_folder(&entry.path(), &below, depth + 1, limits, walk);
        }
    } else if is_file {
        walk.met += 1;
        (limits.progress)(walk.met);
        match os_name.to_str() {
            Some(name) => walk_file(entry, name, within, walk),
            None => walk.skip(below, SkipReason::NotDocument),
        }
    }
}

fn walk_file(entry: &fs::DirEntry, name: &str, within: &str, walk: &mut VaultWalk) {
    let below = joined(within, name);
    if name.starts_with('.') {
        match icloud_placeholder_of(name) {
            Some(real) => {
                let real_below = joined(within, real);
                walk.present.insert(real_below.clone());
                match note_rule(real) {
                    None => walk.icloud_only += 1,
                    Some(reason) => walk.skip(real_below, reason),
                }
            }
            // A dot file is system furniture (`.DS_Store`) unless its name reads as a secret.
            None if names_a_secret(name) => walk.skip(below, SkipReason::SecretName),
            None => {}
        }
        return;
    }
    walk.present.insert(below.clone());
    if let Some(reason) = note_rule(name) {
        walk.skip(below, reason);
        return;
    }
    match entry.metadata() {
        Err(_) => walk.leave_unread(&below, below.clone()),
        Ok(metadata) if only_in_the_cloud(&metadata) => walk.icloud_only += 1,
        Ok(_) if walk.files.len() >= NOTE_VAULT_MAX_FILES => walk.truncated = true,
        // Its bytes are on this disk, so opening it starts no download.
        Ok(_) if fs::File::open(entry.path()).is_err() => {
            walk.leave_unread(&below, below.clone());
        }
        Ok(_) => walk.files.push(WalkedFile {
            path: entry.path(),
            within: below,
        }),
    }
}
