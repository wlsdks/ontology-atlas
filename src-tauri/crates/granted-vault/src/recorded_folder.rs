//! A code folder as a file of the vault names it. Anyone may have written that file, so the disk is asked
//! only what calls no other computer.

#[cfg(not(windows))]
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use super::scope::{Way, way_to};

/// Why a recorded folder was not seen where the record says.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum NotSeen {
    /// It is on another computer, so the disk was not asked.
    NotAsked,
    Gone,
    /// The record holds the real path of a folder, so a link on it was put there since.
    BehindALink,
    /// The system gave no answer, or refused one.
    Unanswered,
}

/// The real path of the folder at `recorded`. Windows answers from a walk that follows no link; the other
/// systems follow one, and the record's digest tells that it led elsewhere.
pub(crate) fn recorded_folder(recorded: &Path) -> Result<PathBuf, NotSeen> {
    match way_to(recorded) {
        Way::Elsewhere => Err(NotSeen::NotAsked),
        Way::LedAway => Err(NotSeen::BehindALink),
        // The walk follows no link, so it may find out what the name is.
        Way::Open | Way::Untold => real_folder(recorded),
    }
}

#[cfg(windows)]
fn real_folder(recorded: &Path) -> Result<PathBuf, NotSeen> {
    use confined_files::{WalkRefusal, WalkedFolder};
    WalkedFolder::open(recorded)
        .map(|folder| folder.real_path())
        .map_err(|refusal| match refusal {
            WalkRefusal::Missing | WalkRefusal::NotAFolder => NotSeen::Gone,
            WalkRefusal::Link | WalkRefusal::Moved => NotSeen::BehindALink,
            WalkRefusal::Cloud | WalkRefusal::Io(_) => NotSeen::Unanswered,
        })
}

#[cfg(not(windows))]
fn real_folder(recorded: &Path) -> Result<PathBuf, NotSeen> {
    let real =
        confined_files::verbatim::canonicalize(recorded).map_err(|error| match error.kind() {
            ErrorKind::NotFound | ErrorKind::NotADirectory => NotSeen::Gone,
            _ => NotSeen::Unanswered,
        })?;
    if real.is_dir() {
        Ok(real)
    } else {
        Err(NotSeen::Gone)
    }
}
