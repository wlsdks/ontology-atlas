//! A note vault (an Obsidian vault) brought into the open folder as raw sources under
//! `sources/obsidian/<vault>/`. Rust remembers the one vault the person picked or dropped, walks it
//! under note rules and offers its files; the page sends back only those offers. The vault is
//! opened to read, never written.

use super::dropped::{SkippedCounts, SkippedFile};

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

#[cfg(test)]
#[path = "note_vault/bindings_tests.rs"]
mod bindings_tests;
