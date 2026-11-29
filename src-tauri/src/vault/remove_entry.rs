//! Removing one vault entry, a folder with everything in it too, through handles that a folder
//! swapped for a link cannot redirect.
//!
//! The command checks the path, then removes it. A removal by path between those two steps follows
//! whatever the path names by then: a parent folder renamed away and replaced by a link to a folder
//! outside the vault sends a recursive removal there. So the removal never goes by path from the
//! root again.
//!
//! - Unix: every folder from the vault root to the entry's parent is opened with
//!   `openat(O_NOFOLLOW)`, and the entry is removed with `unlinkat` on that open parent. A folder's
//!   contents are listed and removed through the folder's own open handle, and an entry that is a
//!   link is unlinked, never entered.
//! - Windows: every folder from the vault root to the entry's parent is opened without following a
//!   reparse point and held open without `FILE_SHARE_DELETE`, so none can be renamed or replaced
//!   while the removal runs; a reparse point on the way is refused. Below that, std's
//!   `remove_dir_all` opens each entry relative to its parent's handle and removes a reparse point
//!   itself, never its target.

use std::path::Path;

/// Removes `name` from the folder `parent_relative` names below `root` (both from the canonical
/// vault path, so no component is a link). A folder goes only when `recursive` or empty.
pub(super) fn remove_below(
    root: &Path,
    parent_relative: &Path,
    name: &std::ffi::OsStr,
    recursive: bool,
) -> Result<(), String> {
    platform::remove_below(root, parent_relative, name, recursive)
}

#[cfg(unix)]
mod platform {
    use rustix::fs::{AtFlags, Dir, FileType, Mode, OFlags};
    use std::ffi::{CStr, CString, OsStr};
    use std::io;
    use std::os::fd::{AsFd, OwnedFd};
    use std::path::Path;

    pub(super) fn remove_below(
        root: &Path,
        parent_relative: &Path,
        name: &OsStr,
        recursive: bool,
    ) -> Result<(), String> {
        use std::os::unix::ffi::OsStrExt;

        let root_handle = crate::confined_files::open_absolute_directory_no_follow(root)?;
        let parent = crate::confined_files::open_relative_directory(&root_handle, parent_relative)?
            .ok_or_else(|| io::Error::from_raw_os_error(libc::ENOENT).to_string())?;
        let name = CString::new(name.as_bytes())
            .map_err(|_| String::from("remove target contains an unsupported NUL byte"))?;
        remove_entry_at(&parent, &name, recursive).map_err(|error| error.to_string())
    }

    fn is_folder(dir: impl AsFd, name: &CStr) -> io::Result<bool> {
        let stat = rustix::fs::statat(dir, name, AtFlags::SYMLINK_NOFOLLOW)?;
        Ok(FileType::from_raw_mode(stat.st_mode) == FileType::Directory)
    }

    fn remove_entry_at(parent: &std::fs::File, name: &CStr, recursive: bool) -> io::Result<()> {
        if !is_folder(parent, name)? {
            // A file, or a link of any kind: the entry itself goes, never what a link names.
            return Ok(rustix::fs::unlinkat(parent, name, AtFlags::empty())?);
        }
        if recursive {
            remove_contents(parent, name)?;
        }
        Ok(rustix::fs::unlinkat(parent, name, AtFlags::REMOVEDIR)?)
    }

    /// Empties the folder `name` in `parent`, entering it with `O_NOFOLLOW`: a folder swapped for
    /// a link after its type was read fails to open instead of being entered.
    fn remove_contents(parent: impl AsFd, name: &CStr) -> io::Result<()> {
        let folder: OwnedFd = rustix::fs::openat(
            parent,
            name,
            OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC,
            Mode::empty(),
        )?;
        // Listed first, then removed: removing while the listing is open may skip entries.
        let mut names = Vec::new();
        for entry in Dir::read_from(&folder)? {
            let entry = entry?;
            let entry_name = entry.file_name();
            if entry_name != c"." && entry_name != c".." {
                names.push(entry_name.to_owned());
            }
        }
        for entry_name in names {
            if is_folder(&folder, entry_name.as_c_str())? {
                remove_contents(&folder, entry_name.as_c_str())?;
                rustix::fs::unlinkat(&folder, entry_name.as_c_str(), AtFlags::REMOVEDIR)?;
            } else {
                rustix::fs::unlinkat(&folder, entry_name.as_c_str(), AtFlags::empty())?;
            }
        }
        Ok(())
    }
}

#[cfg(windows)]
mod platform {
    use std::ffi::OsStr;
    use std::fs;
    use std::io;
    use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
    use std::path::{Component, Path};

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
        recursive: bool,
    ) -> Result<(), String> {
        let run = || -> io::Result<()> {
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
            let result = if attributes & FILE_ATTRIBUTE_DIRECTORY == 0 {
                fs::remove_file(&path)
            } else if recursive && !is_link {
                // Opens each entry relative to its parent's handle and removes a reparse point
                // itself, never its target.
                fs::remove_dir_all(&path)
            } else {
                // An empty folder, or a directory junction or link: the link goes, the folder it
                // names stays.
                fs::remove_dir(&path)
            };
            drop(pinned);
            result
        };
        run().map_err(|error| error.to_string())
    }
}

#[cfg(not(any(unix, windows)))]
mod platform {
    pub(super) fn remove_below(
        _root: &std::path::Path,
        _parent_relative: &std::path::Path,
        _name: &std::ffi::OsStr,
        _recursive: bool,
    ) -> Result<(), String> {
        Err(String::from("removing vault entries is not supported here"))
    }
}
