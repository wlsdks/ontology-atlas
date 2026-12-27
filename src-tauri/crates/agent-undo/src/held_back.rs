//! Why a file keeps its write group from being put back.

use std::fs;
use std::path::Path;

use atlas_contract::PageType;
use serde::Serialize;

use crate::conversation_record::{ConversationRecord, GroupFile, Place, WriteGroup};
use crate::undo_error::UndoError;
use crate::vault_scan::{VaultScan, current_hash, tracks};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, PageType)]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs")]
#[serde(rename_all = "camelCase")]
pub enum HeldBack {
    /// The file no longer holds what the turn left: someone changed it since.
    Edited,
    /// The editor holds words typed into the file the turn made, saved nowhere yet.
    Unsaved,
    /// A later write of the same conversation, still standing, changed the file too.
    LaterWrite,
    /// The write changed only the letter case of the name, and this disk opens the file under both.
    LetterCase,
}

/// Why `file` of the change at `place` keeps it from being put back, `None` when it does not: the file
/// holds what the turn left, or what an unfinished undo already put back. One that keeps changing
/// while it is read is someone's edit in progress.
pub(crate) fn held_back(
    root: &Path,
    scan: Option<&VaultScan>,
    record: &ConversationRecord,
    place: Place,
    file: &GroupFile,
) -> Result<Option<HeldBack>, UndoError> {
    let Some(group) = record.at(place) else {
        return Err(UndoError::UnknownGroup);
    };
    if file.is_not_copied() {
        return Ok(Some(HeldBack::Edited));
    }
    let known = scan.and_then(|scan| scan.files.get(&file.path));
    let hash = match current_hash(root, &file.path, known) {
        Ok(hash) => hash,
        // Too large to read is too large to vouch for: the group is not put back over it.
        Err(UndoError::FileKeptChanging(_) | UndoError::FileTooLarge(_)) => {
            return Ok(Some(HeldBack::Edited));
        }
        // The undo of the notes goes on.
        Err(_) if !tracks(root, &file.path) => return Ok(Some(HeldBack::Edited)),
        Err(error) => return Err(error),
    };
    if hash == file.after || (group.is_half_undone() && hash == file.before) {
        return Ok(None);
    }
    if changed_letter_case(group, file) && !is_listed_as_named(root, &file.path) {
        return Ok(Some(HeldBack::LetterCase));
    }
    let later_groups = match place {
        Place::Group(index) => index + 1,
        // It stands in no order with the groups.
        Place::CannotTell(_) => 0,
    };
    let later_write = record
        .groups
        .iter()
        .skip(later_groups)
        .rev()
        .filter(|later| later.undone_at_ms.is_none())
        .flat_map(|later| &later.files)
        .find(|later| later.path == file.path);
    Ok(Some(match later_write {
        Some(later) if later.after == hash => HeldBack::LaterWrite,
        _ => HeldBack::Edited,
    }))
}

/// Whether the group deleted `file` and created one whose name differs in letter case alone.
fn changed_letter_case(group: &WriteGroup, file: &GroupFile) -> bool {
    file.after.is_none()
        && group.files.iter().any(|other| {
            other.before.is_none()
                && other.path != file.path
                && other.path.to_lowercase() == file.path.to_lowercase()
        })
}

/// Whether each part of `relative` is in its folder's list as it is spelled. A disk that ignores
/// letter case opens `note.md` where only `Note.md` is listed.
fn is_listed_as_named(root: &Path, relative: &str) -> bool {
    let mut folder = root.to_path_buf();
    relative.split('/').all(|name| {
        let is_listed = fs::read_dir(&folder)
            .is_ok_and(|entries| entries.flatten().any(|entry| entry.file_name() == name));
        folder.push(name);
        is_listed
    })
}
