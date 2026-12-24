//! One import's state and the placing of each offered file: the destination folders, a free name,
//! and the record of what already landed.

use std::collections::HashMap;
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use ::confined_files::{composed_name, folded_name};

use super::discovery_rules::{SkipReason, discovery_skip_reason};
use super::file_hashing::copy_hashing;
use super::import_destination::{
    existing_file_hashes, name_taken, spelled_in, split_destination, split_stem_and_extension,
};
use super::import_undo::WrittenByImport;
use super::note_vault::{BroughtCopies, NOTE_VAULT_SOURCES_FOLDER, NoteVaultCopy};
use super::source_copy::{Placed, copy_source_into, place_source_at};
use super::source_import::SourceImportResult;
use super::source_offer::{Landing, SourceOffer, open_offered_file};
use crate::vault::GrantedVault;

pub(super) struct ImportRun<'a> {
    pub(super) root_path: &'a str,
    pub(super) folder: &'static str,
    /// The open folder.
    pub(super) root: GrantedVault,
    pub(super) target: PathBuf,
    /// `(sha256, relative path)` of every file already under the folder, hashed once per import
    /// when its first first-free-name offer comes; a note-vault copy never asks.
    pub(super) existing: Option<Vec<(String, String)>>,
    pub(super) landed: HashMap<PathBuf, String>,
    pub(super) folder_names: HashMap<PathBuf, HashMap<String, String>>,
    /// The note-vault copies this import placed, recorded when it ends.
    pub(super) brought: BroughtCopies,
    /// What this import put on the disk, which its undo takes back.
    pub(super) written: WrittenByImport,
}

impl ImportRun<'_> {
    pub(super) fn copy_one(
        &mut self,
        source_path: &str,
        offer: Option<&SourceOffer>,
    ) -> SourceImportResult {
        let Some(offer) = offer else {
            return refused_without_offer(source_path);
        };
        let canonical = &offer.canonical;
        let picked_name = canonical.file_name().map_or_else(
            || source_path.to_string(),
            |name| name.to_string_lossy().to_string(),
        );
        let failure = |reason: &str| failed_import_result(&picked_name, reason);

        if let Some(relative) = self.landed.get(canonical) {
            return duplicate_import_result(picked_name.clone(), relative, None, None);
        }

        let Some((folders, base_name)) = split_destination(&offer.relative) else {
            return failure("unusable-file-name");
        };
        // Stored in the form every page and agent names it by, whatever form its own file has.
        let base_name = composed_name(&base_name).into_owned();

        let mut source = match open_offered_file(offer) {
            Ok(source) => source,
            Err(reason) => return failure(reason),
        };
        let length = offer.length();
        let hash = match hash_offered(&mut source, length) {
            Ok(hash) => hash,
            Err(reason) => return failure(reason),
        };
        if let Landing::NoteVault(copy) = &offer.landing {
            let (placed, relative) =
                self.place_note_vault_copy(picked_name, &folders, &base_name, copy, &hash, source);
            self.written.brought(&placed, relative, canonical);
            if let Some(relative) = placed
                .relative_path
                .as_ref()
                .filter(|_| placed.status != "failed")
            {
                self.landed.insert(canonical.clone(), relative.clone());
            }
            return placed;
        }
        if let Some((_, relative)) = self
            .existing_hashes()
            .iter()
            .find(|(existing_hash, _)| *existing_hash == hash)
        {
            return duplicate_import_result(picked_name, relative, Some(hash), Some(length));
        }

        let (directory, folders) = match self.prepare_destination_folders(&folders, true) {
            Ok(prepared) => prepared,
            Err(reason) => return failure(&reason),
        };
        let (stem, extension) = split_stem_and_extension(&base_name);
        let mut candidate = base_name.clone();
        let mut suffix = 2;
        while name_taken(&directory, &candidate) {
            candidate = format!("{stem} ({suffix}){extension}");
            suffix += 1;
            if suffix > 999 {
                break;
            }
        }
        if name_taken(&directory, &candidate) {
            return failure("file-name-conflict-limit");
        }
        let folder_relative = std::iter::once(self.folder)
            .chain(folders.iter().map(String::as_str))
            .collect::<Vec<_>>()
            .join("/");
        // The check above can lose a race; publishing never replaces, so a name taken since
        // passes to the next number.
        let names = std::iter::once(candidate)
            .chain((suffix..=999).map(|n| format!("{stem} ({n}){extension}")));
        let copied = source
            .seek(SeekFrom::Start(0))
            .map_err(|_| "source-unreadable".to_string())
            .and_then(|_| {
                copy_source_into(self.root_path, &folder_relative, names, &hash, &mut source)
            });
        let (hash, length, candidate) = match copied {
            Ok(Some(written)) => written,
            Ok(None) => return failure("file-name-conflict-limit"),
            Err(error) => return failure(&error),
        };
        let renamed = candidate != base_name;
        let relative = format!("{folder_relative}/{candidate}");
        self.existing_hashes()
            .push((hash.clone(), relative.clone()));
        self.landed.insert(canonical.clone(), relative.clone());
        self.written
            .copied(relative.clone(), hash.clone(), canonical.clone());
        SourceImportResult {
            picked_name,
            status: if renamed { "renamed" } else { "added" }.into(),
            relative_path: Some(as_listed(&relative)),
            sha256: Some(hash),
            size: Some(length),
            reason: None,
        }
    }
}

/// A path the app never offered; one named like a password or key file is told apart.
fn refused_without_offer(source_path: &str) -> SourceImportResult {
    let picked_name = Path::new(source_path).file_name().map_or_else(
        || source_path.to_string(),
        |name| name.to_string_lossy().to_string(),
    );
    let reason = if discovery_skip_reason(&picked_name) == Some(SkipReason::SecretName) {
        "source-secret-name"
    } else {
        "source-not-offered"
    };
    failed_import_result(&picked_name, reason)
}

impl ImportRun<'_> {
    fn existing_hashes(&mut self) -> &mut Vec<(String, String)> {
        let (root, folder) = (&self.root, self.folder);
        self.existing
            .get_or_insert_with(|| existing_file_hashes(root, folder).unwrap_or_default())
    }

    /// A note-vault file lands at its own path under `obsidian/<vault>/`, never a numbered name:
    /// an earlier copy that still holds what Atlas wrote is replaced, one with the same bytes is
    /// left, and one somebody edited is kept and said so. Its folders keep the vault's letter
    /// case, so a replaced copy is the one the scan compared. Answers its path as the disk has it.
    fn place_note_vault_copy(
        &mut self,
        picked_name: String,
        folders: &[String],
        base_name: &str,
        copy: &NoteVaultCopy,
        hash: &str,
        mut source: std::fs::File,
    ) -> (SourceImportResult, String) {
        let failure = |reason: &str| (failed_import_result(&picked_name, reason), String::new());
        if folders.first().map(String::as_str) != Some(NOTE_VAULT_SOURCES_FOLDER)
            || folders.len() < 2
        {
            return failure("source-not-offered");
        }
        let (directory, folders) = match self.prepare_destination_folders(folders, false) {
            Ok(prepared) => prepared,
            Err(reason) => return failure(&reason),
        };
        let base_name = spelled_in(&directory, base_name).unwrap_or_else(|| base_name.to_string());
        let folder_relative = std::iter::once(self.folder)
            .chain(folders.iter().map(String::as_str))
            .collect::<Vec<_>>()
            .join("/");
        let (placed, hash_now, length) = match place_source_at(
            self.root_path,
            &folder_relative,
            &base_name,
            hash,
            copy.replaces.as_deref(),
            &mut source,
        ) {
            Ok(placed) => placed,
            Err(error) => return failure(&error),
        };
        self.brought.add(copy, hash_now.clone());
        let relative = format!("{folder_relative}/{base_name}");
        if let Some(existing) = self.existing.as_mut() {
            existing.push((hash_now.clone(), relative.clone()));
        }
        let result = if placed == Placed::Same {
            duplicate_import_result(picked_name, &relative, Some(hash_now), Some(length))
        } else {
            SourceImportResult {
                picked_name,
                status: if placed == Placed::Replaced {
                    "replaced"
                } else {
                    "added"
                }
                .into(),
                relative_path: Some(as_listed(&relative)),
                sha256: Some(hash_now),
                size: Some(length),
                reason: None,
            }
        };
        (result, relative)
    }

    /// Creates each folder below the destination, refusing a link or a file in the way, as
    /// the sources folder itself is checked; the platform writer then re-checks. With
    /// `fold_case`, a folder named like an existing one in another letter case is that folder
    /// (`Meetings` joins `meetings`), so a case-sensitive disk never grows a second one beside it.
    /// One named like an existing one in the other Unicode form always is that folder, and a new
    /// one is named composed.
    fn prepare_destination_folders(
        &mut self,
        folders: &[String],
        fold_case: bool,
    ) -> Result<(PathBuf, Vec<String>), String> {
        let mut directory = self.target.clone();
        let mut placed = Vec::with_capacity(folders.len());
        for asked in folders {
            let composed = composed_name(asked);
            let known = self
                .folder_names_in(&directory)
                .get(&folded_name(asked))
                .filter(|known| fold_case || composed_name(known) == composed);
            let name = known.map_or_else(|| composed.into_owned(), Clone::clone);
            let parent = directory.clone();
            directory.push(&name);
            match fs::symlink_metadata(&directory) {
                Ok(metadata) if metadata.file_type().is_symlink() || !metadata.is_dir() => {
                    return Err("import-destination-not-a-folder".into());
                }
                Ok(_) => {}
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                    fs::create_dir(&directory)
                        .map_err(|_| "import-destination-unwritable".to_string())?;
                    self.written.made_folder(&self.root, &directory);
                }
                Err(_) => return Err("import-destination-unwritable".into()),
            }
            self.folder_names_in(&parent)
                .insert(folded_name(&name), name.clone());
            placed.push(name);
        }
        Ok((directory, placed))
    }

    /// Folder names under `directory`, keyed as [`folded_name`] folds them; listed once per import.
    fn folder_names_in(&mut self, directory: &Path) -> &mut HashMap<String, String> {
        self.folder_names
            .entry(directory.to_path_buf())
            .or_insert_with(|| {
                fs::read_dir(directory).map_or_default(|entries| {
                    entries
                        .flatten()
                        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
                        .map(|entry| {
                            let name = entry.file_name().to_string_lossy().into_owned();
                            (folded_name(&name), name)
                        })
                        .collect()
                })
            })
    }
}

/// The sha256 of an offered file, read whole. Fewer or more bytes than the file held when it was
/// offered mean an editor is saving it: Obsidian empties a note before it writes it again, and a
/// read in between ends early without an error.
fn hash_offered(source: &mut impl Read, offered_length: u64) -> Result<String, &'static str> {
    match copy_hashing(source, &mut std::io::sink()) {
        Ok((hash, length)) if length == offered_length => Ok(hash),
        Ok(_) => Err("source-changed-since-offered"),
        Err(_) => Err("source-unreadable"),
    }
}

/// The path as the folder's listing names the file: composed, however the disk stores the name. The
/// page opens what this answers, and the listing knows no other form.
fn as_listed(relative: &str) -> String {
    vault_document::nfc(relative).into_owned()
}

fn failed_import_result(picked_name: &str, reason: &str) -> SourceImportResult {
    SourceImportResult {
        picked_name: picked_name.to_string(),
        status: "failed".into(),
        relative_path: None,
        sha256: None,
        size: None,
        reason: Some(reason.to_string()),
    }
}

fn duplicate_import_result(
    picked_name: String,
    relative: &str,
    sha256: Option<String>,
    size: Option<u64>,
) -> SourceImportResult {
    SourceImportResult {
        picked_name,
        status: "duplicate".into(),
        relative_path: Some(as_listed(relative)),
        sha256,
        size,
        reason: None,
    }
}

#[cfg(test)]
mod tests;
