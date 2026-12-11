//! The repository's Claude Code memory folder, and the only writes Harness Improve makes: Keep and
//! Undo of one `atlas-<kind>.md` note and its index line.

use super::contract::{ConfigFs, KeepWrite, Kind, MemoryFolder, Reason, WriteError};
use std::path::Path;

/// The memory folders Claude Code keeps for `repo_root` under `config_home`, read through `fs`.
pub fn discover(
    _fs: &dyn ConfigFs,
    _config_home: &Path,
    _repo_root: &Path,
) -> Result<Vec<MemoryFolder>, Reason> {
    Ok(Vec::new())
}

/// Creates `kind`'s note from `rules.<key>` in `locale` and appends its index line, index last,
/// keeping the index's earlier version in `versions`. Refuses under `managed` before any write.
pub fn keep(
    _memory_folder: &Path,
    _versions: &Path,
    _kind: Kind,
    _locale: &str,
    managed: bool,
) -> Result<KeepWrite, WriteError> {
    if managed {
        return Err(WriteError::Managed);
    }
    Err(WriteError::WriteFailed)
}

/// Removes the index line, then moves the note into `versions` only if its bytes are Atlas's.
pub fn undo(_write: &KeepWrite, _versions: &Path) -> Result<(), WriteError> {
    Err(WriteError::UndoChanged)
}
