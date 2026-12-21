use super::{MeaningTransitionRootIdentity, checked_root};
use std::fs;
#[cfg(unix)]
use std::io::Read;
use std::io::Write;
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
    let root_handle = crate::confined_files::open_absolute_directory_no_follow(root)?;
    let (parent, name) = crate::confined_files::open_entry_parent(&root_handle, relative)?;
    checked_root(root_path, expected)?;
    verify_named_parent(root, relative, &parent)?;
    let metadata = parent.metadata().map_err(|error| error.to_string())?;
    if metadata.nlink() == 0 {
        return Err("meaning transition archive parent identity changed".into());
    }
    publish_in_open_parent(&parent, &name, bytes, limit)
}

/// The vault-open sweep removes a leftover only under a name it recognises.
pub(super) fn temporary_name() -> String {
    ::confined_files::next_create_temporary_name()
}

#[cfg(unix)]
pub(super) fn publish_in_open_parent(
    parent: &fs::File,
    name: &std::ffi::CStr,
    bytes: &[u8],
    limit: usize,
) -> Result<bool, String> {
    use crate::directory_handles::{create_new_file_at, link_at, remove_file_at};
    use std::os::unix::fs::MetadataExt;
    if bytes.len() > limit {
        return Err("archive payload exceeds byte budget".into());
    }
    let temporary_name =
        std::ffi::CString::new(temporary_name()).map_err(|error| error.to_string())?;
    let mut temporary = create_new_file_at(parent, temporary_name.as_c_str(), 0o600)
        .map_err(|error| error.to_string())?;
    let result = (|| {
        temporary
            .write_all(bytes)
            .map_err(|error| error.to_string())?;
        temporary.sync_all().map_err(|error| error.to_string())?;
        if temporary
            .metadata()
            .map_err(|error| error.to_string())?
            .nlink()
            != 1
        {
            return Err("meaning transition temporary identity changed".into());
        }
        match link_at(parent, &temporary_name, name) {
            Ok(()) => {
                parent.sync_all().map_err(|error| error.to_string())?;
                Ok(true)
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                existing_matches(parent, name, bytes, limit)
            }
            Err(error) => Err(error.to_string()),
        }
    })();
    #[cfg(all(test, unix))]
    after_the_link();
    // A member once linked is published, so a temporary that cannot be removed now fails nothing:
    // it is left to the vault-open sweep, and the readers do not count its link.
    if let Err(error) = remove_file_at(parent, &temporary_name) {
        log::warn!("could not remove a meaning transition temporary: {error}");
    }
    result
}

/// The links of the file `metadata` describes, opened in `parent`, besides any Atlas temporary in
/// `parent` itself: a publication whose temporary could not be removed leaves that name for the
/// vault-open sweep. Every other link counts, so a member also named elsewhere stays refused.
#[cfg(unix)]
fn links_besides_leftovers(parent: &fs::File, metadata: &fs::Metadata) -> Result<u64, String> {
    use crate::directory_handles::{entry_facts_at, entry_names};
    use std::os::unix::fs::MetadataExt;
    let links = metadata.nlink();
    if links <= 1 {
        return Ok(links);
    }
    let mut leftovers = 0;
    for name in entry_names(parent).map_err(|error| error.to_string())? {
        let name = name.map_err(|error| error.to_string())?;
        let is_leftover = name
            .to_str()
            .is_ok_and(::confined_files::is_atlas_temporary)
            && entry_facts_at(parent, name.as_c_str())
                .is_ok_and(|facts| facts.device == metadata.dev() && facts.inode == metadata.ino());
        leftovers += u64::from(is_leftover);
    }
    Ok(links.saturating_sub(leftovers))
}

#[cfg(all(test, unix))]
thread_local! {
    /// A test's change made once a member is linked and before its temporary is removed.
    static AFTER_THE_LINK: std::cell::Cell<Option<Box<dyn FnOnce()>>> =
        const { std::cell::Cell::new(None) };
}

/// Makes `change` once, on this thread, between the next link and its temporary's removal.
#[cfg(all(test, unix))]
pub(super) fn on_the_next_link(change: impl FnOnce() + 'static) {
    AFTER_THE_LINK.set(Some(Box::new(change)));
}

#[cfg(all(test, unix))]
fn after_the_link() {
    if let Some(change) = AFTER_THE_LINK.take() {
        change();
    }
}

#[cfg(unix)]
fn existing_matches(
    parent: &fs::File,
    name: &std::ffi::CStr,
    expected: &[u8],
    limit: usize,
) -> Result<bool, String> {
    let mut file = crate::directory_handles::open_file_at(parent, name)
        .map_err(|_| "existing meaning transition member cannot be read safely".to_string())?;
    let metadata = file.metadata().map_err(|error| error.to_string())?;
    if !metadata.is_file()
        || links_besides_leftovers(parent, &metadata)? != 1
        || metadata.len() as usize != expected.len()
        || metadata.len() as usize > limit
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
    let root_handle = crate::confined_files::open_absolute_directory_no_follow(&root)?;
    let (parent, name) = open_existing_parent(&root_handle, relative)?;
    let mut file = crate::directory_handles::open_file_at(&parent, name.as_c_str())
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
        current = crate::directory_handles::open_folder_at(
            &current,
            name.as_c_str(),
            crate::directory_handles::FolderOpening::Listable,
        )
        .map_err(|(_, error)| error.to_string())?;
    }
    Ok((current, file_name))
}

#[cfg(not(unix))]
pub(super) fn publish_confined(
    root_path: &str,
    _root: &Path,
    expected: &MeaningTransitionRootIdentity,
    relative: &str,
    bytes: &[u8],
    limit: usize,
) -> Result<bool, String> {
    use std::fs::OpenOptions;
    if bytes.len() > limit {
        return Err("archive payload exceeds byte budget".into());
    }
    let parent_relative = Path::new(relative)
        .parent()
        .ok_or_else(|| "meaning transition path has no parent".to_string())?;
    let parent_relative = parent_relative
        .to_str()
        .ok_or_else(|| "meaning transition path is not UTF-8".to_string())?;
    let directory = crate::resolve_directory_target_inside(root_path, parent_relative)?;
    fs::create_dir_all(&directory).map_err(|error| error.to_string())?;
    crate::ensure_inside_canonical(root_path, &directory)?;
    let target = crate::resolve_write_target_inside(root_path, relative)?;
    checked_root(root_path, expected)?;
    let temporary = target.with_file_name(temporary_name());
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temporary)
        .map_err(|e| e.to_string())?;
    file.write_all(bytes).map_err(|e| e.to_string())?;
    file.sync_all().map_err(|e| e.to_string())?;
    let result = match fs::hard_link(&temporary, &target) {
        Ok(()) => Ok(true),
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
            if fs::read(&target).map_err(|e| e.to_string())? == bytes {
                Ok(false)
            } else {
                Err("meaning transition identity conflict; existing bytes were preserved".into())
            }
        }
        Err(error) => Err(error.to_string()),
    };
    // As on Unix: once linked, the member is published and a leftover is the sweep's.
    if let Err(error) = fs::remove_file(&temporary) {
        log::warn!("could not remove a meaning transition temporary: {error}");
    }
    result
}

#[cfg(not(unix))]
pub(super) fn read_confined(
    root_path: &str,
    expected: &MeaningTransitionRootIdentity,
    relative: &str,
    limit: usize,
) -> Result<Vec<u8>, String> {
    checked_root(root_path, expected)?;
    let target = crate::resolve_existing_inside(root_path, relative)?;
    let metadata = fs::symlink_metadata(&target).map_err(|e| e.to_string())?;
    if metadata.file_type().is_symlink() || !metadata.is_file() || metadata.len() > limit as u64 {
        return Err("meaning transition member is not a bounded regular file".into());
    }
    let bytes = fs::read(target).map_err(|e| e.to_string())?;
    if bytes.len() > limit {
        return Err("meaning transition member exceeds byte budget".into());
    }
    Ok(bytes)
}
