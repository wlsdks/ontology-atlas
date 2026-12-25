use super::{MeaningTransitionRootIdentity, checked_root};
#[cfg(unix)]
use std::fs;
#[cfg(unix)]
use std::io::{Read, Write};
#[cfg(not(unix))]
use std::path::Path;

#[cfg(unix)]
fn archive_directory_identity(root: &std::path::Path) -> Result<Option<(u64, u64)>, String> {
    use std::os::unix::fs::MetadataExt;
    let mut path = root.to_path_buf();
    for component in [".ontology-atlas", "meaning-transitions"] {
        path.push(component);
        let metadata = match fs::symlink_metadata(&path) {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(error.to_string()),
        };
        if metadata.file_type().is_symlink() || !metadata.is_dir() {
            return Err(
                "meaning transition archive path must contain only real directories".into(),
            );
        }
        if component == "meaning-transitions" {
            return Ok(Some((metadata.dev(), metadata.ino())));
        }
    }
    Ok(None)
}

#[cfg(unix)]
pub(super) fn verify_archive_directory_identity(
    root: &std::path::Path,
    expected: (u64, u64),
) -> Result<(), String> {
    if archive_directory_identity(root)? != Some(expected) {
        return Err("meaning transition archive directory identity changed".into());
    }
    Ok(())
}

#[cfg(unix)]
pub(super) fn publish_confined(
    root_path: &str,
    root: &std::path::Path,
    expected: &MeaningTransitionRootIdentity,
    relative: &str,
    bytes: &[u8],
    limit: usize,
) -> Result<bool, String> {
    use std::os::unix::fs::MetadataExt;
    if bytes.len() > limit {
        return Err("archive payload exceeds byte budget".into());
    }
    checked_root(root_path, expected)?;
    let root_handle = confined_files::folder_entries::open_absolute_directory_no_follow(root)?;
    let (parent, name) = confined_files::folder_entries::open_entry_parent(&root_handle, relative)?;
    checked_root(root_path, expected)?;
    verify_named_parent(root, relative, &parent)?;
    let metadata = parent.metadata().map_err(|error| error.to_string())?;
    if metadata.nlink() == 0 {
        return Err("meaning transition archive parent identity changed".into());
    }
    publish_in_open_parent(&parent, &name, bytes, limit)
}

#[cfg(unix)]
pub(super) fn publish_in_open_parent(
    parent: &fs::File,
    name: &std::ffi::CStr,
    bytes: &[u8],
    limit: usize,
) -> Result<bool, String> {
    if bytes.len() > limit {
        return Err("archive payload exceeds byte budget".into());
    }
    let published = confined_files::folder_entries::create_first_free_entry_with(
        parent,
        [name.to_owned()],
        0o600,
        |file| file.write_all(bytes),
    )?;
    match published {
        Some(_) => Ok(true),
        None => existing_matches(parent, name, bytes, limit),
    }
}

/// The links of the file `metadata` describes, opened in `parent`, besides any Atlas temporary in
/// `parent` itself: a publication that linked its temporary, and could not remove it, left that name
/// for the vault-open sweep. Every other link counts, so a member also named elsewhere stays refused.
#[cfg(unix)]
fn links_besides_leftovers(parent: &fs::File, metadata: &fs::Metadata) -> Result<u64, String> {
    use confined_files::directory_handles::{entry_facts_at, entry_names};
    use std::os::unix::fs::MetadataExt;
    let links = metadata.nlink();
    if links <= 1 {
        return Ok(links);
    }
    let mut leftovers = 0;
    for name in entry_names(parent).map_err(|error| error.to_string())? {
        let name = name.map_err(|error| error.to_string())?;
        let is_leftover = name.to_str().is_ok_and(confined_files::is_atlas_temporary)
            && entry_facts_at(parent, name.as_c_str())
                .is_ok_and(|facts| facts.device == metadata.dev() && facts.inode == metadata.ino());
        leftovers += u64::from(is_leftover);
    }
    Ok(links.saturating_sub(leftovers))
}

#[cfg(unix)]
fn existing_matches(
    parent: &fs::File,
    name: &std::ffi::CStr,
    expected: &[u8],
    limit: usize,
) -> Result<bool, String> {
    let mut file = confined_files::directory_handles::open_file_at(parent, name)
        .map_err(|_| "existing meaning transition member cannot be read safely".to_string())?;
    let metadata = file.metadata().map_err(|error| error.to_string())?;
    if !metadata.is_file()
        || links_besides_leftovers(parent, &metadata)? != 1
        || metadata.len() != expected.len() as u64
        || metadata.len() > limit as u64
    {
        return Err("meaning transition identity conflict; existing bytes were preserved".into());
    }
    let mut bytes = Vec::new();
    (&mut file)
        .take((limit + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(|error| error.to_string())?;
    if bytes != expected {
        return Err("meaning transition identity conflict; existing bytes were preserved".into());
    }
    Ok(false)
}

#[cfg(unix)]
fn verify_named_parent(
    root: &std::path::Path,
    relative: &str,
    pinned: &fs::File,
) -> Result<(), String> {
    use std::os::unix::fs::MetadataExt;
    let relative_parent = std::path::Path::new(relative)
        .parent()
        .ok_or_else(|| "meaning transition path has no parent".to_string())?;
    let named =
        fs::symlink_metadata(root.join(relative_parent)).map_err(|error| error.to_string())?;
    let held = pinned.metadata().map_err(|error| error.to_string())?;
    if named.file_type().is_symlink()
        || !named.is_dir()
        || named.dev() != held.dev()
        || named.ino() != held.ino()
    {
        return Err("meaning transition archive parent changed before publication".into());
    }
    Ok(())
}

#[cfg(unix)]
pub(super) fn read_confined(
    root_path: &str,
    expected: &MeaningTransitionRootIdentity,
    relative: &str,
    limit: usize,
) -> Result<Vec<u8>, String> {
    checked_root(root_path, expected)?;
    let root = std::path::PathBuf::from(&expected.canonical_path);
    let root_handle = confined_files::folder_entries::open_absolute_directory_no_follow(&root)?;
    let (parent, name) = open_existing_parent(&root_handle, relative)?;
    let mut file = confined_files::directory_handles::open_file_at(&parent, name.as_c_str())
        .map_err(|(_, error)| error.to_string())?;
    let before = file.metadata().map_err(|error| error.to_string())?;
    if !before.is_file()
        || links_besides_leftovers(&parent, &before)? != 1
        || before.len() > limit as u64
    {
        return Err("meaning transition member is not a bounded regular file".into());
    }
    let mut bytes = Vec::new();
    (&mut file)
        .take((limit + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(|error| error.to_string())?;
    if bytes.len() > limit {
        return Err("meaning transition member exceeds byte budget".into());
    }
    let after = file.metadata().map_err(|error| error.to_string())?;
    if before.len() != after.len() || before.modified().ok() != after.modified().ok() {
        return Err("meaning transition member changed while it was read".into());
    }
    checked_root(root_path, expected)?;
    Ok(bytes)
}

#[cfg(unix)]
fn open_existing_parent(
    root: &fs::File,
    relative: &str,
) -> Result<(fs::File, std::ffi::CString), String> {
    use std::os::unix::ffi::OsStrExt;
    let path = std::path::Path::new(relative);
    if !path.is_relative() {
        return Err("meaning transition path must be relative".into());
    }
    let mut components = path.components().collect::<Vec<_>>();
    let file_name = match components.pop() {
        Some(std::path::Component::Normal(name)) => {
            std::ffi::CString::new(name.as_bytes()).map_err(|error| error.to_string())?
        }
        _ => return Err("meaning transition path has no safe file name".into()),
    };
    let mut current = root.try_clone().map_err(|error| error.to_string())?;
    for component in components {
        let name = match component {
            std::path::Component::Normal(name) => {
                std::ffi::CString::new(name.as_bytes()).map_err(|error| error.to_string())?
            }
            _ => return Err("meaning transition path contains an unsafe component".into()),
        };
        current = confined_files::directory_handles::open_folder_at(
            &current,
            name.as_c_str(),
            confined_files::directory_handles::FolderOpening::Listable,
        )
        .map_err(|(_, error)| error.to_string())?;
    }
    Ok((current, file_name))
}

/// Refuses as `observe_meaning_transition_root` does on this platform, which no archive call
/// gets past, so no member is ever written here by its path.
#[cfg(not(unix))]
pub(super) fn publish_confined(
    _root_path: &str,
    _root: &Path,
    _expected: &MeaningTransitionRootIdentity,
    _relative: &str,
    _bytes: &[u8],
    _limit: usize,
) -> Result<bool, String> {
    Err(super::UNAVAILABLE.into())
}

#[cfg(not(unix))]
pub(super) fn read_confined(
    root_path: &str,
    expected: &MeaningTransitionRootIdentity,
    relative: &str,
    limit: usize,
) -> Result<Vec<u8>, String> {
    checked_root(root_path, expected)?;
    let file = granted_vault::GrantedVault::named(root_path)?.open_file(relative)?;
    if file.metadata().map_err(|e| e.to_string())?.len() > limit as u64 {
        return Err("meaning transition member is not a bounded regular file".into());
    }
    let mut bytes = Vec::new();
    std::io::Read::read_to_end(&mut std::io::Read::take(file, limit as u64 + 1), &mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() > limit {
        return Err("meaning transition member exceeds byte budget".into());
    }
    Ok(bytes)
}
