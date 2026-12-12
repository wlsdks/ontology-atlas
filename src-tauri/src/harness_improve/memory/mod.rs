//! The repository's Claude Code memory folder, and the only writes Harness Improve makes: Keep and
//! Undo of one `atlas-<kind>.md` note and its index line.

pub mod folders;
pub mod index;
pub mod instructions;
mod normal_form;
pub mod note;
#[cfg(test)]
mod tests;
#[cfg(target_os = "macos")]
pub mod writes;

/// Keep and Undo swap files with macOS's `RENAME_SWAP`. Improve runs on macOS only, so elsewhere
/// every write refuses before it touches a file.
#[cfg(not(target_os = "macos"))]
pub mod writes {
    use super::super::contract::{KeepWrite, Kind, WriteError};
    use std::path::Path;

    /// What an Undo did, as on macOS.
    #[derive(Debug, Clone, PartialEq)]
    pub struct Undone {
        pub result: Result<(), WriteError>,
        pub index_left: Option<Option<String>>,
    }

    pub(crate) struct NoPause;

    pub(crate) fn keep_with(
        _: &Path,
        _: &Path,
        _: Kind,
        _: &str,
        _: bool,
        _: Option<&str>,
        _: &mut NoPause,
    ) -> Result<KeepWrite, WriteError> {
        Err(WriteError::WriteFailed)
    }

    pub(crate) fn undo_with(_: &KeepWrite, _: &Path, _: &mut NoPause) -> Result<(), WriteError> {
        Err(WriteError::WriteFailed)
    }

    pub(crate) fn settle_with(
        _: &Path,
        _: &Path,
        _: Kind,
        _: &str,
        _: &mut NoPause,
    ) -> Result<Option<KeepWrite>, WriteError> {
        Err(WriteError::WriteFailed)
    }

    pub(crate) fn undo_reporting_with(_: &KeepWrite, _: &Path, _: &mut NoPause) -> Undone {
        Undone {
            result: Err(WriteError::WriteFailed),
            index_left: None,
        }
    }
}

use super::contract::{ConfigFs, KeepWrite, Kind, MemoryFolder, Reason, WriteError};
use std::path::Path;

/// The memory folders Claude Code keeps for `repo_root` (its real path) under `config_home`, read
/// through `fs`: `autoMemoryDirectory` from managed or user settings when set, else
/// `projects/<name>/memory`. Paths show the home folder as `~`; `chosen` is the caller's.
pub fn discover(
    fs: &dyn ConfigFs,
    config_home: &Path,
    repo_root: &Path,
) -> Result<Vec<MemoryFolder>, Reason> {
    folders::discover_in(fs, config_home, repo_root, &folders::Machine::current())
}

/// Creates `kind`'s note from `rules.<key>` in `locale` and appends its index line, index last,
/// keeping the index's earlier version in `versions`. `index_sha256` is the index the check read
/// (`IndexFacts::sha256`, `None` when it had none); any other index refuses with `changedSince`.
/// Refuses under `managed` before any write.
pub fn keep(
    memory_folder: &Path,
    versions: &Path,
    kind: Kind,
    locale: &str,
    managed: bool,
    index_sha256: Option<&str>,
) -> Result<KeepWrite, WriteError> {
    writes::keep_with(
        memory_folder,
        versions,
        kind,
        locale,
        managed,
        index_sha256,
        &mut writes::NoPause,
    )
}

/// Removes the index line, then moves the note into `versions` only if its bytes are Atlas's.
pub fn undo(write: &KeepWrite, versions: &Path) -> Result<(), WriteError> {
    writes::undo_with(write, versions, &mut writes::NoPause)
}

/// A Keep the app ended inside: what it wrote when the index holds its line, so the ledger can
/// take it; otherwise its note moves into `versions` while its bytes are Atlas's, and `None`.
pub fn settle(
    memory_folder: &Path,
    versions: &Path,
    kind: Kind,
    locale: &str,
) -> Result<Option<KeepWrite>, WriteError> {
    writes::settle_with(memory_folder, versions, kind, locale, &mut writes::NoPause)
}

/// `undo`, with the index it left when it changed the index.
pub fn undo_reporting(write: &KeepWrite, versions: &Path) -> writes::Undone {
    writes::undo_reporting_with(write, versions, &mut writes::NoPause)
}
