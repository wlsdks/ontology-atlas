//! Takes back what the last import into a folder wrote: each copy while it still holds the bytes
//! Atlas wrote, then the folders the import made, once they are empty. The files a person brought
//! are never touched, and a copy whose own file is gone or holds something else now is kept, since it
//! is then the only one of what it holds. So is one whose own file became a link to a copy.
//!
//! The page names an import, never a path: what may be removed is what this process wrote. It is
//! kept in memory alone, so a quit ends the offer.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::collections::HashSet;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use crate::canonical_root;
use crate::vault::remove_entry::remove_empty_folder;
use crate::vault::save_over::Over;
use crate::vault::write::remove_as_person;

use super::running_imports::{ImportingFolder, folder_imports};
use super::source_import::SourceImportResult;

/// What one import put on the disk, each path below the open folder.
#[derive(Debug, Default)]
pub(super) struct WrittenByImport {
    copies: Vec<WrittenCopy>,
    /// Earlier copies this import wrote over: what they held is gone, so they cannot come back.
    replaced: Vec<String>,
    /// In the order they were made, so a folder stands after the one that holds it.
    folders: Vec<PathBuf>,
}

#[derive(Debug)]
struct WrittenCopy {
    relative: String,
    sha256: String,
    /// The file it was copied from.
    original: PathBuf,
}

impl WrittenByImport {
    pub(super) fn copied(&mut self, relative: String, sha256: String, original: PathBuf) {
        self.copies.push(WrittenCopy {
            relative,
            sha256,
            original,
        });
    }

    /// What one note-vault offer did, `relative` being the copy's path as the disk names it.
    pub(super) fn brought(
        &mut self,
        result: &SourceImportResult,
        relative: String,
        original: &Path,
    ) {
        match (result.status.as_str(), &result.sha256) {
            ("added", Some(sha256)) => {
                self.copied(relative, sha256.clone(), original.to_path_buf());
            }
            ("replaced", _) => self.replaced.push(relative),
            _ => {}
        }
    }

    pub(super) fn made_folder(&mut self, root: &Path, folder: &Path) {
        if let Ok(relative) = folder.strip_prefix(root) {
            self.folders.push(relative.to_path_buf());
        }
    }
}

pub(super) struct LastImport {
    id: String,
    written: WrittenByImport,
}

/// An import without a new copy leaves the offer of the one before it standing.
pub(super) fn remember_import(root: &Path, id: &str, written: WrittenByImport) {
    if written.copies.is_empty() {
        return;
    }
    let last = LastImport {
        id: id.to_string(),
        written,
    };
    folder_imports().last.insert(root.to_path_buf(), last);
}

#[derive(Debug, serde::Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ImportUndoReport {
    pub removed: Vec<String>,
    pub kept: Vec<KeptCopy>,
}

#[derive(Debug, serde::Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct KeptCopy {
    pub relative_path: String,
    pub reason: KeptReason,
}

/// Why an imported copy was not taken back; `replaced` wrote over an earlier copy, whose text is gone.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "kebab-case")]
pub enum KeptReason {
    Changed,
    Gone,
    OriginalGone,
    OriginalChanged,
    Replaced,
    Unremovable,
}

/// Takes back the import `import_id` names when it is still the folder's last one.
#[tauri::command(async)]
pub fn undo_source_import(
    root_path: String,
    import_id: String,
) -> Result<ImportUndoReport, String> {
    crate::blocking::in_place(|| {
        let root = canonical_root(&root_path)?;
        let Some(_folder) = ImportingFolder::claim(root.clone()) else {
            return Err("import-already-running".into());
        };
        let written = {
            let mut imports = folder_imports();
            let last = imports.last.get(&root);
            if last.is_none_or(|import| import.id != import_id) {
                return Err("import-not-undoable".into());
            }
            imports.last.remove(&root).map(|import| import.written)
        };
        Ok(take_back(&root_path, &root, written.unwrap_or_default()))
    })
}

fn take_back(root_path: &str, root: &Path, written: WrittenByImport) -> ImportUndoReport {
    let mut report = ImportUndoReport {
        removed: Vec::new(),
        kept: Vec::new(),
    };
    let copies: HashSet<PathBuf> = written
        .copies
        .iter()
        .map(|copy| root.join(&copy.relative))
        .filter(|path| fs::symlink_metadata(path).is_ok_and(|found| found.is_file()))
        .filter_map(|path| crate::verbatim::canonicalize(&path).ok())
        .collect();
    for copy in written.copies {
        let relative_path = vault_document::nfc(&copy.relative).into_owned();
        match remove_copy(root_path, root, &copies, &copy) {
            Ok(()) => report.removed.push(relative_path),
            Err(reason) => report.kept.push(KeptCopy {
                relative_path,
                reason,
            }),
        }
    }
    report
        .kept
        .extend(written.replaced.iter().map(|relative| KeptCopy {
            relative_path: vault_document::nfc(relative).into_owned(),
            reason: KeptReason::Replaced,
        }));
    for folder in written.folders.iter().rev() {
        // One that holds anything stays, and so does the one above it.
        if let Err(error) = remove_empty_folder(root, folder) {
            log::debug!("a folder the import made stays: {error}");
        }
    }
    report
}

/// The writer compares the copy's bytes with what Atlas wrote right before it removes it. A link
/// put in the copy's place is somebody's own and stays.
fn remove_copy(
    root_path: &str,
    root: &Path,
    copies: &HashSet<PathBuf>,
    copy: &WrittenCopy,
) -> Result<(), KeptReason> {
    if !copy.original.is_file() {
        return Err(KeptReason::OriginalGone);
    }
    match crate::verbatim::canonicalize(&copy.original) {
        // A link, or a linked folder, now leads from the person's file to a copy: they have no other.
        Ok(original) if copies.contains(&original) => return Err(KeptReason::OriginalGone),
        Ok(_) => {}
        Err(error) => {
            log::warn!("an imported copy stays, its own file could not be followed: {error}");
            return Err(KeptReason::Unremovable);
        }
    }
    match super::file_hashing::hash_path(&copy.original) {
        Ok(hash) if hash == copy.sha256 => {}
        Ok(_) => return Err(KeptReason::OriginalChanged),
        Err(error) => {
            log::warn!("an imported copy stays, its own file could not be read: {error}");
            return Err(KeptReason::Unremovable);
        }
    }
    if fs::symlink_metadata(root.join(&copy.relative)).is_ok_and(|found| !found.is_file()) {
        return Err(KeptReason::Changed);
    }
    remove_as_person(root_path, &copy.relative, Over::Sha256(&copy.sha256)).map_err(|error| {
        log::warn!(
            "an imported copy was not taken back: {}",
            String::from(error)
        );
        why_kept(root, copy)
    })
}

/// Why a copy the writer refused to remove stands as it does.
fn why_kept(root: &Path, copy: &WrittenCopy) -> KeptReason {
    let path = root.join(&copy.relative);
    match fs::symlink_metadata(&path) {
        Err(error) if error.kind() == ErrorKind::NotFound => KeptReason::Gone,
        Err(_) => KeptReason::Unremovable,
        Ok(found) if !found.is_file() => KeptReason::Changed,
        Ok(_) => match super::file_hashing::hash_path(&path) {
            Ok(hash) if hash != copy.sha256 => KeptReason::Changed,
            _ => KeptReason::Unremovable,
        },
    }
}

#[cfg(test)]
mod tests;
