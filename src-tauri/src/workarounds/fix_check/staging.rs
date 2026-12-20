//! What Atlas commits of a fix, read one changed path at a time without following any link: every
//! folder on the way and the entry itself are opened relative to the one before with `O_NOFOLLOW`
//! (on Windows a reparse point is refused instead), and the type and size come from the same open
//! descriptor the bytes are read from. A job the agent left running can swap an entry between two
//! steps, but then the open fails or reads the entry it opened; it can never make Atlas read a
//! file behind a link. A link is stored as a link: its target's name, never what it leads to.

use std::io::Read;
use std::path::{Component, Path};

/// Names that configure an agent, an editor or Git itself wherever they sit. A fix never commits a
/// change under one: each agent's sandbox guards only its own settings, so one agent could write
/// another's, and once merged they would set up the next run outside any sandbox.
const SETTINGS_NAMES: &[&str] = &[
    ".claude",
    ".codex",
    ".agents",
    ".mcp.json",
    ".cursor",
    ".vscode",
    ".idea",
    ".envrc",
    ".gitmodules",
    ".gitattributes",
    ".githooks",
];

/// Whether `path` is, or lies under, a name in `SETTINGS_NAMES`.
pub(crate) fn is_settings_path(path: &str) -> bool {
    path.split('/').any(|name| SETTINGS_NAMES.contains(&name))
}

/// One changed path as the worktree holds it now.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Entry {
    /// An ordinary file's bytes, and whether it is executable.
    File { bytes: Vec<u8>, executable: bool },
    /// A link's target, as written in the link. Windows commits none.
    #[cfg_attr(windows, allow(dead_code))]
    Link { target: Vec<u8> },
    /// Nothing at the path, or a folder: the path leaves the commit.
    Gone,
}

/// Why a path is not committed.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Refusal {
    NotAFile,
    TooLarge,
}

/// The parts of a repository-relative path, when each is a plain name.
fn parts(path: &str) -> Option<Vec<&std::ffi::OsStr>> {
    Path::new(path)
        .components()
        .map(|part| match part {
            Component::Normal(name) => Some(name),
            _ => None,
        })
        .collect()
}

/// Reads at most `largest` bytes of `file`; a file that grew past it since its size was read is
/// too large too.
fn read_capped(file: impl Read, largest: u64) -> Result<Vec<u8>, Refusal> {
    let mut bytes = Vec::new();
    file.take(largest + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| Refusal::NotAFile)?;
    if bytes.len() as u64 > largest {
        return Err(Refusal::TooLarge);
    }
    Ok(bytes)
}

#[cfg(unix)]
pub(super) fn read_entry(root: &Path, path: &str, largest: u64) -> Result<Entry, Refusal> {
    use crate::directory_handles::{
        FolderOpening, Refusal as Opening, open_file_at, open_file_facts, open_folder_at,
        open_folder_no_follow,
    };
    use rustix::fs::FileType;
    use std::os::unix::fs::PermissionsExt as _;

    let parts = parts(path).ok_or(Refusal::NotAFile)?;
    let (last, folders) = parts.split_last().ok_or(Refusal::NotAFile)?;
    let mut folder =
        open_folder_no_follow(root, FolderOpening::PassThrough).map_err(|_| Refusal::NotAFile)?;
    for name in folders {
        folder = match open_folder_at(&folder, *name, FolderOpening::PassThrough) {
            Ok(next) => next,
            // A folder on the way that is now a link or a file: the path is gone from it.
            Err((Opening::Link | Opening::NotAFolder | Opening::Missing, _)) => {
                return Ok(Entry::Gone);
            }
            Err(_) => return Err(Refusal::NotAFile),
        };
    }
    match open_file_at(&folder, *last) {
        Ok(file) => {
            let facts = open_file_facts(&file).map_err(|_| Refusal::NotAFile)?;
            match facts.kind {
                FileType::RegularFile => {}
                FileType::Directory => return Ok(Entry::Gone),
                _ => return Err(Refusal::NotAFile),
            }
            if facts.size > largest {
                return Err(Refusal::TooLarge);
            }
            let executable = file
                .metadata()
                .is_ok_and(|meta| meta.permissions().mode() & 0o111 != 0);
            Ok(Entry::File {
                bytes: read_capped(&file, largest)?,
                executable,
            })
        }
        Err((Opening::Link, _)) => {
            let target = rustix::fs::readlinkat(&folder, *last, Vec::new())
                .map_err(|_| Refusal::NotAFile)?;
            Ok(Entry::Link {
                target: target.into_bytes(),
            })
        }
        Err((Opening::Missing | Opening::NotAFolder, _)) => Ok(Entry::Gone),
        Err(_) => Err(Refusal::NotAFile),
    }
}

/// Windows has no `O_NOFOLLOW`: each folder on the way is checked to be no reparse point, and the
/// entry is opened as the reparse point itself (`FILE_FLAG_OPEN_REPARSE_POINT`) and refused when
/// its own handle says it is one. A link is not committed there.
#[cfg(windows)]
pub(super) fn read_entry(root: &Path, path: &str, largest: u64) -> Result<Entry, Refusal> {
    use std::os::windows::fs::{MetadataExt as _, OpenOptionsExt as _};
    use windows_sys::Win32::Storage::FileSystem::{
        FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
    };

    let parts = parts(path).ok_or(Refusal::NotAFile)?;
    let mut at = root.to_path_buf();
    for (index, name) in parts.iter().enumerate() {
        at.push(name);
        let Ok(meta) = std::fs::symlink_metadata(&at) else {
            return Ok(Entry::Gone);
        };
        if meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return Err(Refusal::NotAFile);
        }
        if index + 1 < parts.len() && !meta.is_dir() {
            return Ok(Entry::Gone);
        }
    }
    let file = std::fs::OpenOptions::new()
        .read(true)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS)
        .open(&at)
        .map_err(|_| Refusal::NotAFile)?;
    let meta = file.metadata().map_err(|_| Refusal::NotAFile)?;
    if meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
        return Err(Refusal::NotAFile);
    }
    if meta.is_dir() {
        return Ok(Entry::Gone);
    }
    if !meta.is_file() {
        return Err(Refusal::NotAFile);
    }
    if meta.len() > largest {
        return Err(Refusal::TooLarge);
    }
    Ok(Entry::File {
        bytes: read_capped(&file, largest)?,
        executable: false,
    })
}

#[cfg(all(test, unix))]
mod tests {
    use super::{Entry, read_entry};

    /// A folder on the way swapped for a link to a folder holding a file of the same name: the
    /// path is gone from the fix, and the file behind the link is never read.
    #[test]
    fn a_folder_swapped_for_a_link_is_not_followed() {
        let root_holder = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        // The walk starts at `/` and follows no link, so the temporary folder's real path.
        let root = &std::fs::canonicalize(root_holder.path()).unwrap();
        let outside_path = outside.path();
        std::fs::write(outside_path.join("a.ts"), "SECRET").unwrap();
        std::os::unix::fs::symlink(outside_path, root.join("src")).unwrap();
        assert_eq!(read_entry(root, "src/a.ts", 1024), Ok(Entry::Gone));
        assert_eq!(
            read_entry(root, "src", 1024),
            Ok(Entry::Link {
                target: outside_path.as_os_str().as_encoded_bytes().to_vec()
            })
        );
    }
}
