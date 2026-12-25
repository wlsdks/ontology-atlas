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
//!   while the removal runs; a link or a junction on the way is refused. A cloud client's folder is
//!   a reparse point too, and is the folder itself.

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

/// Removes the folder `relative` names below `root` (the canonical vault path) when it holds
/// nothing. An error, nothing removed, when it holds anything, is gone, or a link stands on the way.
pub(super) fn remove_empty_folder(root: &Path, relative: &Path) -> Result<(), String> {
    let name = relative
        .file_name()
        .ok_or_else(|| String::from("remove target must include a final name"))?;
    let parent_relative = relative.parent().unwrap_or_else(|| Path::new(""));
    platform::remove_empty_folder(root, parent_relative, name)
}

#[cfg(any(windows, test))]
const FILE_ATTRIBUTE_DIRECTORY: u32 = 0x0000_0010;

/// What a Windows name holds: a file or a folder, or a link or junction that names another one.
#[cfg(any(windows, test))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Found {
    File,
    Folder,
    LinkToFile,
    LinkToFolder,
}

#[cfg(any(windows, test))]
impl Found {
    /// `names_another` is `FileType::is_symlink`, which on Windows is the check of
    /// `confined-files`' `plain_file`: a reparse point whose tag is a name surrogate. A cloud
    /// client's reparse point is none, and a tag that cannot be read is an error of the metadata.
    fn of(attributes: u32, names_another: bool) -> Self {
        match (names_another, attributes & FILE_ATTRIBUTE_DIRECTORY != 0) {
            (false, false) => Self::File,
            (false, true) => Self::Folder,
            (true, false) => Self::LinkToFile,
            (true, true) => Self::LinkToFolder,
        }
    }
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

        let root_handle = confined_files::folder_entries::open_absolute_directory_no_follow(root)?;
        let parent =
            confined_files::folder_entries::open_relative_directory(&root_handle, parent_relative)?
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

    pub(super) fn remove_empty_folder(
        root: &Path,
        parent_relative: &Path,
        name: &OsStr,
    ) -> Result<(), String> {
        let root_handle = confined_files::folder_entries::open_absolute_directory_no_follow(root)?;
        let parent =
            confined_files::folder_entries::open_relative_directory(&root_handle, parent_relative)?
                .ok_or_else(|| io::Error::from_raw_os_error(libc::ENOENT).to_string())?;
        rustix::fs::unlinkat(&parent, name, AtFlags::REMOVEDIR)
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

    use super::{Conflict, Entry, FOLDER_REFUSED, Found};

    const FILE_SHARE_READ: u32 = 0x0000_0001;
    const FILE_SHARE_WRITE: u32 = 0x0000_0002;
    const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000;
    const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;

    fn found(metadata: &fs::Metadata) -> Found {
        Found::of(
            metadata.file_attributes(),
            metadata.file_type().is_symlink(),
        )
    }

    /// A folder held open so it cannot be renamed or deleted (no `FILE_SHARE_DELETE`), refused
    /// when it is a junction or a symbolic link.
    fn pin_folder(path: &Path) -> io::Result<fs::File> {
        let folder = fs::OpenOptions::new()
            .read(true)
            .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
            .open(path)?;
        if found(&folder.metadata()?) != Found::Folder {
            return Err(io::Error::other(
                "resolved path must stay inside the selected vault",
            ));
        }
        Ok(folder)
    }

    /// The folder `parent_relative` names below `root`, with every folder on the way held.
    fn pin_down_to(
        root: &Path,
        parent_relative: &Path,
    ) -> io::Result<(std::path::PathBuf, Vec<fs::File>)> {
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
        Ok((path, pinned))
    }

    pub(super) fn remove_empty_folder(
        root: &Path,
        parent_relative: &Path,
        name: &OsStr,
    ) -> Result<(), String> {
        let run = || -> io::Result<()> {
            let (mut path, pinned) = pin_down_to(root, parent_relative)?;
            path.push(name);
            if found(&fs::symlink_metadata(&path)?) != Found::Folder {
                return Err(io::Error::other("a link is not removed as a folder"));
            }
            let removed = fs::remove_dir(&path);
            drop(pinned);
            removed
        };
        run().map_err(|error| error.to_string())
    }

    pub(super) fn remove_below(
        root: &Path,
        parent_relative: &Path,
        name: &OsStr,
        conflict: Conflict<'_>,
    ) -> Result<(), String> {
        let run = || -> io::Result<Option<String>> {
            let (mut path, pinned) = pin_down_to(root, parent_relative)?;
            path.push(name);
            let removed = match found(&fs::symlink_metadata(&path)?) {
                Found::Folder => return Ok(Some(FOLDER_REFUSED.into())),
                Found::File => {
                    if let Some(conflict) = conflict(Entry { path: &path })? {
                        return Ok(Some(conflict));
                    }
                    fs::remove_file(&path)
                }
                Found::LinkToFile => fs::remove_file(&path),
                // A directory junction or link is removed as the folder entry it is; the folder it
                // names stays.
                Found::LinkToFolder => fs::remove_dir(&path),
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

    pub(super) fn remove_empty_folder(
        _root: &std::path::Path,
        _parent_relative: &std::path::Path,
        _name: &std::ffi::OsStr,
    ) -> Result<(), String> {
        Err(String::from("removing vault entries is not supported here"))
    }
}

#[cfg(test)]
mod tests {
    use super::{FILE_ATTRIBUTE_DIRECTORY, Found};

    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0000_0400;

    #[test]
    fn a_cloud_clients_reparse_point_is_the_entry_itself_and_a_link_or_a_junction_never_is() {
        let folder = FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT;
        let file = FILE_ATTRIBUTE_REPARSE_POINT;
        assert_eq!(Found::of(folder, false), Found::Folder);
        assert_eq!(Found::of(file, false), Found::File);
        assert_eq!(Found::of(folder, true), Found::LinkToFolder);
        assert_eq!(Found::of(file, true), Found::LinkToFile);
        assert_eq!(Found::of(FILE_ATTRIBUTE_DIRECTORY, false), Found::Folder);
        assert_eq!(Found::of(0, false), Found::File);
    }
}
