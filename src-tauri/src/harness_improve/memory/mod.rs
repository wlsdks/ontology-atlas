//! The repository's Claude Code memory folder, and the only writes Harness Improve makes: Keep and
//! Undo of one `atlas-<kind>.md` note and its index line.

pub mod folders;
mod hangul;
pub mod index;
pub mod instructions;
pub mod note;
#[cfg(test)]
mod tests;
pub mod writes;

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
/// keeping the index's earlier version in `versions`. Refuses under `managed` before any write.
pub fn keep(
    memory_folder: &Path,
    versions: &Path,
    kind: Kind,
    locale: &str,
    managed: bool,
) -> Result<KeepWrite, WriteError> {
    writes::keep_with(
        memory_folder,
        versions,
        kind,
        locale,
        managed,
        &mut writes::NoPause,
    )
}

/// Removes the index line, then moves the note into `versions` only if its bytes are Atlas's.
pub fn undo(write: &KeepWrite, versions: &Path) -> Result<(), WriteError> {
    writes::undo_with(write, versions)
}
