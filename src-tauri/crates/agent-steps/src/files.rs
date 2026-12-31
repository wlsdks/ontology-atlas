//! One file of a worktree, read and written whole.
#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "a file of the worktree is put back with its link or its right to run, after its folder was found behind no link"
)]

use std::fs;
use std::io::{self, Write as _};
use std::path::{Path, PathBuf};

use confined_files::{FileStamp, remove_empty_folder, where_it_leads, write_file_durably_with};
use serde::{Deserialize, Serialize};

pub const MOST_OF_A_FILE: u64 = 8 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FileKind {
    Plain,
    Executable,
    Link,
}

/// What stands under a name. A link is its target.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Stands {
    NoFile,
    File {
        kind: FileKind,
        bytes: Vec<u8>,
    },
    /// Too large, or the system did not hand it over.
    NotRead {
        kind: FileKind,
    },
}

impl Stands {
    pub(crate) fn file(&self) -> Option<(FileKind, &[u8])> {
        match self {
            Self::File { kind, bytes } => Some((*kind, bytes)),
            Self::NoFile | Self::NotRead { .. } => None,
        }
    }

    pub(crate) fn bytes(&self) -> Option<&[u8]> {
        self.file().map(|(_, bytes)| bytes)
    }
}

fn kind_of(facts: &fs::Metadata) -> FileKind {
    if facts.is_symlink() {
        return FileKind::Link;
    }
    #[cfg(unix)]
    if std::os::unix::fs::PermissionsExt::mode(&facts.permissions()) & 0o100 != 0 {
        return FileKind::Executable;
    }
    FileKind::Plain
}

/// Whether the folder that holds `path` is in the worktree itself, behind no link.
fn lies_in(top: &Path, path: &Path) -> bool {
    let Some(folder) = path.parent() else {
        return false;
    };
    let mut there = folder;
    while fs::symlink_metadata(there).is_err() {
        let Some(above) = there.parent() else {
            return false;
        };
        there = above;
    }
    let Ok(below) = there.strip_prefix(top) else {
        return false;
    };
    let (leads, top) = (where_it_leads(there), where_it_leads(top));
    leads.is_some() && leads == top.map(|top| top.join(below))
}

pub(crate) fn stands(top: &Path, name: &str) -> Stands {
    let path = top.join(name);
    let facts = match fs::symlink_metadata(&path) {
        Ok(facts) if facts.is_dir() => return Stands::NoFile,
        Ok(facts) => facts,
        Err(error)
            if matches!(
                error.kind(),
                io::ErrorKind::NotFound | io::ErrorKind::NotADirectory
            ) =>
        {
            return Stands::NoFile;
        }
        Err(_) => {
            return Stands::NotRead {
                kind: FileKind::Plain,
            };
        }
    };
    let kind = kind_of(&facts);
    if !lies_in(top, &path) || facts.len() > MOST_OF_A_FILE {
        return Stands::NotRead { kind };
    }
    let read = match kind {
        FileKind::Link => {
            fs::read_link(&path).map(|target| target.into_os_string().into_encoded_bytes())
        }
        _ if !facts.is_file() => return Stands::NotRead { kind },
        _ => fs::read(&path),
    };
    match read {
        Ok(bytes) if bytes.len() as u64 <= MOST_OF_A_FILE => Stands::File { kind, bytes },
        Err(error) if error.kind() == io::ErrorKind::NotFound => Stands::NoFile,
        Ok(_) | Err(_) => Stands::NotRead { kind },
    }
}

pub(crate) fn stamp(top: &Path, name: &str) -> Option<FileStamp> {
    FileStamp::of_name(&top.join(name)).ok()
}

/// Puts `next` where `now` stands. An error where something else stands there by now, which stays.
pub(crate) fn put(top: &Path, name: &str, now: &Stands, next: &Stands) -> io::Result<()> {
    let path = top.join(name);
    let still = || {
        let is_same = lies_in(top, &path) && stands(top, name) == *now;
        is_same
            .then_some(())
            .ok_or_else(|| io::Error::other("another program changed the file"))
    };
    match next {
        Stands::NotRead { .. } => Err(io::ErrorKind::Unsupported.into()),
        Stands::NoFile => {
            still()?;
            fs::remove_file(&path)?;
            remove_empty_above(top, &path);
            Ok(())
        }
        Stands::File {
            kind: FileKind::Link,
            bytes,
        } => {
            still()?;
            make_folder_of(&path)?;
            if *now != Stands::NoFile {
                fs::remove_file(&path)?;
            }
            link(bytes, &path)
        }
        Stands::File { kind, bytes } => {
            still()?;
            make_folder_of(&path)?;
            let mode = mode_for(&path, *kind);
            write_file_durably_with(
                &path,
                |file| {
                    set_mode(file, mode)?;
                    file.write_all(bytes)
                },
                still,
            )
            .map(drop)
        }
    }
}

fn make_folder_of(path: &Path) -> io::Result<()> {
    path.parent().map_or(Ok(()), fs::create_dir_all)
}

fn remove_empty_above(top: &Path, path: &Path) {
    let mut folder = path.parent().map(PathBuf::from);
    while let Some(empty) = folder.filter(|folder| folder != top && folder.starts_with(top)) {
        if remove_empty_folder(&empty).is_err() {
            return;
        }
        folder = empty.parent().map(PathBuf::from);
    }
}

#[cfg(unix)]
fn link(target: &[u8], path: &Path) -> io::Result<()> {
    let target = std::os::unix::ffi::OsStrExt::from_bytes(target);
    std::os::unix::fs::symlink::<&std::ffi::OsStr, _>(target, path)
}

#[cfg(not(unix))]
fn link(_: &[u8], _: &Path) -> io::Result<()> {
    Err(io::ErrorKind::Unsupported.into())
}

/// The rights of the file that stands there, but for the one to run it.
#[cfg(unix)]
fn mode_for(path: &Path, kind: FileKind) -> u32 {
    let standing = fs::symlink_metadata(path)
        .ok()
        .filter(fs::Metadata::is_file);
    let standing =
        standing.map(|facts| std::os::unix::fs::PermissionsExt::mode(&facts.permissions()));
    let mode = standing.unwrap_or(0o644) & 0o777;
    if kind == FileKind::Executable {
        // Whoever may read it may run it.
        mode | ((mode & 0o444) >> 2)
    } else {
        mode & !0o111
    }
}

#[cfg(not(unix))]
fn mode_for(_: &Path, _: FileKind) -> u32 {
    0
}

#[cfg(unix)]
fn set_mode(file: &fs::File, mode: u32) -> io::Result<()> {
    file.set_permissions(std::os::unix::fs::PermissionsExt::from_mode(mode))
}

#[cfg(not(unix))]
#[expect(
    clippy::unnecessary_wraps,
    reason = "elsewhere there are rights to set"
)]
fn set_mode(_: &fs::File, _: u32) -> io::Result<()> {
    Ok(())
}
