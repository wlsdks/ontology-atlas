//! Writes one imported file into the vault under the first free name, or for a note-vault copy at
//! its one path, replacing only an earlier copy there; never leaving the destination folder.

#[cfg(not(unix))]
use std::fs;

#[cfg(unix)]
use crate::canonical_root;

use super::file_hashing::copy_hashing;

/// Writes the copy under the first of `names` still free in `folder_relative`, never replacing
/// a file: `(sha256, length, name used)`, or `None` when every name was taken.
#[cfg(unix)]
pub(super) fn copy_source_into(
    root_path: &str,
    folder_relative: &str,
    names: impl Iterator<Item = String>,
    source: &mut impl std::io::Read,
) -> Result<Option<(String, u64, String)>, String> {
    let root = canonical_root(root_path)?;
    let root_handle = crate::confined_files::open_absolute_directory_no_follow(&root)?;
    let (parent, _) =
        crate::confined_files::open_entry_parent(&root_handle, &format!("{folder_relative}/name"))
            .map_err(|_| "import-destination-not-a-folder".to_string())?;
    let names = names.filter_map(|name| std::ffi::CString::new(name).ok());
    let published =
        crate::confined_files::create_first_free_entry_with(&parent, names, 0o666, |file| {
            copy_hashing(source, file)
        })
        .map_err(|_| "import-destination-unwritable".to_string())?;
    Ok(published.map(|((hash, length), name)| (hash, length, name.to_string_lossy().into_owned())))
}

/// Windows lacks `openat`/`O_NOFOLLOW`, so `resolve_write_target_inside` checks the
/// path instead, the same rule `write_vault_text_file` uses, or bytes could escape.
/// `create_new` never replaces; a copy that fails removes only the file it created.
#[cfg(not(unix))]
pub(super) fn copy_source_into(
    root_path: &str,
    folder_relative: &str,
    names: impl Iterator<Item = String>,
    source: &mut impl std::io::Read,
) -> Result<Option<(String, u64, String)>, String> {
    for name in names {
        let target =
            crate::resolve_write_target_inside(root_path, &format!("{folder_relative}/{name}"))?;
        let mut file = match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&target)
        {
            Ok(file) => file,
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(_) => return Err("import-destination-unwritable".into()),
        };
        return match copy_hashing(source, &mut file) {
            Ok((hash, length)) => Ok(Some((hash, length, name))),
            Err(_) => {
                drop(file);
                let _ = fs::remove_file(&target);
                Err("import-destination-unwritable".into())
            }
        };
    }
    Ok(None)
}

/// What a note-vault copy found at its path and did there.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Placed {
    Created,
    Replaced,
    /// The path already held these bytes; nothing was written.
    Same,
}

/// Writes the copy at exactly `folder_relative/name`: creates it when free, replaces a regular
/// file there that holds other bytes, and leaves one that holds `source_hash`. Any other entry
/// there (a folder, a link) is refused, never followed. Returns what was placed and the
/// `(sha256, length)` of the bytes now at the path.
#[cfg(unix)]
pub(super) fn place_source_at(
    root_path: &str,
    folder_relative: &str,
    name: &str,
    source_hash: &str,
    source: &mut (impl std::io::Read + std::io::Seek),
) -> Result<(Placed, String, u64), String> {
    use crate::directory_handles::{entry_facts_at, open_file_at, open_file_facts};
    use rustix::fs::FileType;

    let root = canonical_root(root_path)?;
    let root_handle = crate::confined_files::open_absolute_directory_no_follow(&root)?;
    let (parent, file_name) = crate::confined_files::open_entry_parent(
        &root_handle,
        &format!("{folder_relative}/{name}"),
    )
    .map_err(|_| "import-destination-not-a-folder".to_string())?;
    // A name another writer takes between the look and the create is looked at again, once.
    for _ in 0..2 {
        let facts = match entry_facts_at(&parent, file_name.as_c_str()) {
            Ok(facts) => facts,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                rewind(source)?;
                let created = crate::confined_files::create_first_free_entry_with(
                    &parent,
                    std::iter::once(file_name.clone()),
                    0o666,
                    |file| copy_hashing(source, file),
                )
                .map_err(unwritable)?;
                if let Some(((hash, length), _)) = created {
                    return Ok((Placed::Created, hash, length));
                }
                continue;
            }
            Err(_) => return Err("import-destination-unwritable".into()),
        };
        if facts.kind != FileType::RegularFile {
            return Err("import-destination-unwritable".into());
        }
        let mut earlier = open_file_at(&parent, file_name.as_c_str())
            .map_err(|_| "import-destination-unwritable".to_string())?;
        let opened = open_file_facts(&earlier).map_err(unwritable)?;
        if (opened.device, opened.inode) != (facts.device, facts.inode) {
            continue;
        }
        let (earlier_hash, earlier_length) =
            copy_hashing(&mut earlier, &mut std::io::sink()).map_err(unwritable)?;
        if earlier_hash == source_hash {
            return Ok((Placed::Same, earlier_hash, earlier_length));
        }
        rewind(source)?;
        // The name must still hold the copy judged above, so a file put there since is kept.
        let still_the_earlier_copy = || match entry_facts_at(&parent, file_name.as_c_str()) {
            Ok(now) if (now.device, now.inode) == (facts.device, facts.inode) => Ok(()),
            _ => Err(std::io::Error::other("the earlier copy changed")),
        };
        let (hash, length) = crate::confined_files::write_entry_atomically_with_guard(
            &parent,
            file_name.as_c_str(),
            0o666,
            |file| copy_hashing(source, file),
            still_the_earlier_copy,
        )
        .map_err(unwritable)?;
        return Ok((Placed::Replaced, hash, length));
    }
    Err("import-destination-unwritable".into())
}

/// Windows lacks `openat`, so the folder is checked as a path (`resolve_directory_target_inside`,
/// the rule `write_vault_text_file` uses) and the copy is written beside the name, then renamed
/// on top of it. A reparse point at the name is refused, never followed.
#[cfg(not(unix))]
pub(super) fn place_source_at(
    root_path: &str,
    folder_relative: &str,
    name: &str,
    source_hash: &str,
    source: &mut (impl std::io::Read + std::io::Seek),
) -> Result<(Placed, String, u64), String> {
    use std::os::windows::fs::MetadataExt;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0000_0400;

    let folder = crate::resolve_directory_target_inside(root_path, folder_relative)?;
    if !folder.is_dir() {
        return Err("import-destination-not-a-folder".into());
    }
    let target = folder.join(name);
    match fs::symlink_metadata(&target) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            rewind(source)?;
            if let Some((hash, length, _)) = copy_source_into(
                root_path,
                folder_relative,
                std::iter::once(name.into()),
                source,
            )? {
                return Ok((Placed::Created, hash, length));
            }
            Err("import-destination-unwritable".into())
        }
        Err(_) => Err("import-destination-unwritable".into()),
        Ok(metadata)
            if !metadata.is_file()
                || metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 =>
        {
            Err("import-destination-unwritable".into())
        }
        Ok(_) => {
            let mut earlier = fs::File::open(&target).map_err(unwritable)?;
            let (earlier_hash, earlier_length) =
                copy_hashing(&mut earlier, &mut std::io::sink()).map_err(unwritable)?;
            drop(earlier);
            if earlier_hash == source_hash {
                return Ok((Placed::Same, earlier_hash, earlier_length));
            }
            rewind(source)?;
            let nonce = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|since| since.as_nanos())
                .unwrap_or_default();
            let temporary = folder.join(format!(".atlas-copy-{}-{nonce}.tmp", std::process::id()));
            let written = (|| -> std::io::Result<(String, u64)> {
                let mut file = fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(&temporary)?;
                let written = copy_hashing(source, &mut file)?;
                file.sync_all()?;
                drop(file);
                fs::rename(&temporary, &target)?;
                Ok(written)
            })();
            match written {
                Ok((hash, length)) => Ok((Placed::Replaced, hash, length)),
                Err(_) => {
                    let _ = fs::remove_file(&temporary);
                    Err("import-destination-unwritable".into())
                }
            }
        }
    }
}

fn unwritable<E>(_: E) -> String {
    "import-destination-unwritable".into()
}

fn rewind(source: &mut impl std::io::Seek) -> Result<(), String> {
    source
        .seek(std::io::SeekFrom::Start(0))
        .map(|_| ())
        .map_err(|_| "source-unreadable".to_string())
}

#[cfg(test)]
mod tests;
