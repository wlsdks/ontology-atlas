//! Decides where an imported file may land and which names the destination folder already holds.

use std::borrow::Cow;
use std::fs;
use std::path::Path;

use ::confined_files::{composed_name, decomposed_name};

use super::file_hashing::hash_path;

/// Same value as TS `VAULT_SOURCES_DIR`.
pub(super) const SOURCES_DIR: &str = "sources";
pub(super) fn safe_source_file_name(name: &str) -> Option<String> {
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        return None;
    }
    if trimmed.contains('/') || trimmed.contains('\\') || trimmed.contains('\0') {
        return None;
    }
    // A leading dot would hide the imported file from the vault walk.
    Some(trimmed.trim_start_matches('.').to_string()).filter(|value| !value.is_empty())
}

pub(super) fn split_stem_and_extension(name: &str) -> (String, String) {
    match name.rsplit_once('.') {
        Some((stem, extension)) if !stem.is_empty() => (stem.to_string(), format!(".{extension}")),
        _ => (name.to_string(), String::new()),
    }
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "its signature matches the functions it stands beside, which can fail"
)]
/// Indexed by content hash so the same bytes under another name are recognised.
pub(super) fn existing_file_hashes(
    root: &Path,
    folder: &str,
) -> Result<Vec<(String, String)>, String> {
    let destination = root.join(folder);
    if !destination.is_dir() {
        return Ok(Vec::new());
    }
    let mut existing = Vec::new();
    let mut stack = vec![(destination, String::from(folder))];
    while let Some((directory, prefix)) = stack.pop() {
        let Ok(entries) = fs::read_dir(&directory) else {
            continue;
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with('.') {
                continue;
            }
            let relative = format!("{prefix}/{name}");
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_dir() {
                stack.push((entry.path(), relative));
            } else if file_type.is_file()
                && let Ok(hash) = hash_path(&entry.path())
            {
                existing.push((hash, relative));
            }
        }
    }
    Ok(existing)
}

/// An offer's recorded path, split into folders and a file name that each pass the
/// single-name rule, so no segment can be `..`, absolute, or carry a separator.
pub(super) fn split_destination(relative: &str) -> Option<(Vec<String>, String)> {
    let mut segments = Vec::new();
    for segment in relative.split('/') {
        if cfg!(windows) && segment.contains(':') {
            return None;
        }
        segments.push(safe_source_file_name(segment)?);
    }
    let name = segments.pop()?;
    Some((segments, name))
}

/// The sources folder is read and indexed by path, so a link there would lead both outside.
pub(super) fn refuse_linked_folder(target: &Path) -> Result<(), String> {
    match fs::symlink_metadata(target) {
        Ok(metadata) if metadata.file_type().is_symlink() || !metadata.is_dir() => {
            Err("import-destination-not-a-folder".into())
        }
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.to_string()),
        _ => Ok(()),
    }
}

/// How the folder spells an entry of this name that is there, in the composed form or the other; a
/// dangling link still holds its name.
pub(super) fn spelled_in(target: &Path, name: &str) -> Option<String> {
    [composed_name(name), decomposed_name(name)]
        .into_iter()
        .find(|spelled| fs::symlink_metadata(target.join(&**spelled)).is_ok())
        .map(Cow::into_owned)
}

pub(super) fn name_taken(target: &Path, candidate: &str) -> bool {
    spelled_in(target, candidate).is_some()
}

#[cfg(test)]
mod tests;
