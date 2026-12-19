//! Removing one file of the vault through handles that a folder swapped for a link cannot redirect.
//!
//! The command checks the path, then removes it. A removal by path between those two steps follows
//! whatever the path names by then: a parent folder renamed away and replaced by a link to a folder
//! outside the vault sends the removal there. So the removal never goes by path from the root again.
//!
//! - Unix: every folder from the vault root to the entry's parent is opened with
//!   `openat(O_NOFOLLOW)`, and the entry is removed with `unlinkat` on that open parent.
//! - Windows: every folder from the vault root to the entry's parent is opened without following a
//!   reparse point and held open without `FILE_SHARE_DELETE`, so none can be renamed or replaced
//!   while the removal runs; a reparse point on the way is refused.

use std::path::Path;

use super::write::Entry;

/// The conflict to answer with instead of removing the entry, `None` to remove it.
pub(super) type Conflict<'a> = &'a dyn Fn(Entry<'_>) -> std::io::Result<Option<String>>;

const FOLDER_REFUSED: &str = "a folder is not removed, only a file";

/// Removes the file `name` from the folder `parent_relative` names below `root` (both from the
/// canonical vault path, so no component is a link), unless `conflict` finds another file there
/// right before. A link goes without being asked about: the file it names stays.
pub(super) fn remove_below(
    root: &Path,
    parent_relative: &Path,
    name: &std::ffi::OsStr,
    conflict: Conflict<'_>,
) -> Result<(), String> {
    platform::remove_below(root, parent_relative, name, conflict)
}

#[cfg(unix)]
mod platform {
    use rustix::fs::{AtFlags, FileType};
    use std::ffi::{CString, OsStr};
    use std::io;
    use std::path::Path;

    use super::{Conflict, Entry, FOLDER_REFUSED};

    pub(super) fn remove_below(
        root: &Path,
        parent_relative: &Path,
        name: &OsStr,
        conflict: Conflict<'_>,
    ) -> Result<(), String> {
        use std::os::unix::ffi::OsStrExt;

        let root_handle = crate::confined_files::open_absolute_directory_no_follow(root)?;
        let parent = crate::confined_files::open_relative_directory(&root_handle, parent_relative)?
            .ok_or_else(|| io::Error::from_raw_os_error(libc::ENOENT).to_string())?;
        let name = CString::new(name.as_bytes())
            .map_err(|_| String::from("remove target contains an unsupported NUL byte"))?;
        let stat = rustix::fs::statat(&parent, &name, AtFlags::SYMLINK_NOFOLLOW)
            .map_err(|error| io::Error::from(error).to_string())?;
        match FileType::from_raw_mode(stat.st_mode) {
            FileType::Directory => return Err(FOLDER_REFUSED.into()),
            FileType::Symlink => {}
            _ => {
                let entry = Entry {
                    parent: &parent,
                    name: &name,
                };
                if let Some(conflict) = conflict(entry).map_err(|error| error.to_string())? {
                    return Err(conflict);
                }
            }
        }
        rustix::fs::unlinkat(&parent, &name, AtFlags::empty())
            .map_err(|error| io::Error::from(error).to_string())
    }
}

#[cfg(windows)]
mod platform {
    use std::ffi::OsStr;
    use std::fs;
    use std::io;
    use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
    use std::path::{Component, Path};

    use super::{Conflict, Entry, FOLDER_REFUSED};

    const FILE_SHARE_READ: u32 = 0x0000_0001;
    const FILE_SHARE_WRITE: u32 = 0x0000_0002;
    const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000;
    const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
    const FILE_ATTRIBUTE_DIRECTORY: u32 = 0x0000_0010;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0000_0400;

    /// A folder held open so it cannot be renamed or deleted (no `FILE_SHARE_DELETE`), refused
    /// when it is a reparse point (a junction or a symbolic link).
    fn pin_folder(path: &Path) -> io::Result<fs::File> {
        let folder = fs::OpenOptions::new()
            .read(true)
            .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
            .open(path)?;
        let metadata = folder.metadata()?;
        if metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 || !metadata.is_dir() {
            return Err(io::Error::other(
                "resolved path must stay inside the selected vault",
            ));
        }
        Ok(folder)
    }

    pub(super) fn remove_below(
        root: &Path,
        parent_relative: &Path,
        name: &OsStr,
        conflict: Conflict<'_>,
    ) -> Result<(), String> {
        let run = || -> io::Result<Option<String>> {
            let mut path = root.to_path_buf();
            let mut pinned = vec![pin_folder(&path)?];
            for component in parent_relative.components() {
                let Component::Normal(part) = component else {
                    return Err(io::Error::other(
                        "remove target must be a normal relative path",
                    ));
                };
                path.push(part);
                pinned.push(pin_folder(&path)?);
            }
            path.push(name);
            let attributes = fs::symlink_metadata(&path)?.file_attributes();
            let is_link = attributes & FILE_ATTRIBUTE_REPARSE_POINT != 0;
            let is_folder = attributes & FILE_ATTRIBUTE_DIRECTORY != 0;
            if is_folder && !is_link {
                return Ok(Some(FOLDER_REFUSED.into()));
            }
            if !is_link && let Some(conflict) = conflict(Entry { path: &path })? {
                return Ok(Some(conflict));
            }
            // A directory junction or link is removed as the folder entry it is; the folder it
            // names stays.
            let removed = if is_folder {
                fs::remove_dir(&path)
            } else {
                fs::remove_file(&path)
            };
            drop(pinned);
            removed.map(|()| None)
        };
        match run() {
            Ok(None) => Ok(()),
            Ok(Some(refusal)) => Err(refusal),
            Err(error) => Err(error.to_string()),
        }
    }
}

#[cfg(not(any(unix, windows)))]
mod platform {
    pub(super) fn remove_below(
        _root: &std::path::Path,
        _parent_relative: &std::path::Path,
        _name: &std::ffi::OsStr,
        _conflict: super::Conflict<'_>,
    ) -> Result<(), String> {
        Err(String::from("removing vault entries is not supported here"))
    }
}
