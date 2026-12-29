//! Texts laid as a folder into a repository Git is told to pass over, held for as long as they are read, and
//! taken away again. Every step goes from a folder that is held open, so a link on the way is refused and
//! nothing outside the repository is reached.

use std::ffi::CString;
use std::fs::{File, TryLockError};
use std::io::{self, Read as _, Write as _};
use std::path::{Path, PathBuf};

use rustix::fs::Mode;

use crate::directory_handles::{
    FolderOpening, Refusal, create_new_file_at, open_file_at, open_folder_at,
    open_folder_no_follow, remove_folder_at,
};
use crate::real_paths::real_path;

/// Keeps `git add -A` from taking the copy, this file included.
const IGNORED: (&str, &str) = (".gitignore", "*\n");
const FOLDER_MODE: u16 = 0o755;
const FILE_MODE: u16 = 0o644;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotLaid {
    /// A link stands on the way to the place.
    ThroughLink,
    NoRoom,
    /// This program or another still holds what lies there.
    InUse,
    Refused,
}

/// The folder that lies there. It goes with this, and as long as this stands nobody else removes it.
#[derive(Debug)]
pub struct LaidFolder {
    root: PathBuf,
    place: &'static [&'static str],
    /// The first file in it.
    locked: File,
}

impl Drop for LaidFolder {
    fn drop(&mut self) {
        // What stays is for `clear_laid`.
        let _ = remove(&self.root, self.place);
        let _ = self.locked.unlock();
    }
}

/// Lays `texts`, each at its path with `/` between the parts, into a new folder at `place` below `root`.
/// Whoever calls knows that nothing there is anybody's own.
pub fn lay_folder<'a>(
    root: &Path,
    place: &'static [&'static str],
    texts: impl IntoIterator<Item = (&'a str, &'a str)>,
) -> Result<LaidFolder, NotLaid> {
    clear_laid(root, place)?;
    let root = real_path(root).map_err(|_| NotLaid::Refused)?;
    let folder = made_in(&root, place)?;
    let locked = write_new(&folder, IGNORED.0, IGNORED.1)?;
    let is_locked = locked.try_lock().is_ok();
    let laid = LaidFolder {
        root,
        place,
        locked,
    };
    if !is_locked {
        return Err(NotLaid::Refused);
    }
    for (path, text) in texts {
        let mut folder = folder.try_clone().map_err(|error| not_laid(&error))?;
        let mut parts = path.split('/').peekable();
        while let Some(part) = parts.next() {
            if parts.peek().is_some() {
                folder = folder_in(&folder, part)?;
            } else {
                write_new(&folder, part, text)?;
            }
        }
    }
    Ok(laid)
}

/// Whether what lies at `place` was laid by [`lay_folder`], and is no folder of somebody's own by that name.
pub fn is_laid(root: &Path, place: &[&str]) -> bool {
    let there = real_path(root)
        .ok()
        .and_then(|root| found(&root, place).ok()?);
    let marks = there.and_then(|(_, folder)| open_file_at(&folder, IGNORED.0).ok());
    let mut text = String::new();
    let longest = IGNORED.1.len() as u64 + 1;
    marks.is_some_and(|file| file.take(longest).read_to_string(&mut text).is_ok())
        && text == IGNORED.1
}

/// Removes what lies at `place`, unless somebody holds it. The folders above it stay.
pub fn clear_laid(root: &Path, place: &[&str]) -> Result<(), NotLaid> {
    let root = real_path(root).map_err(|_| NotLaid::Refused)?;
    let Some((_, folder)) = found(&root, place)? else {
        return Ok(());
    };
    let locked = match open_file_at(&folder, IGNORED.0) {
        Ok(file) => match file.try_lock() {
            Ok(()) => Some(file),
            Err(TryLockError::WouldBlock) => return Err(NotLaid::InUse),
            Err(TryLockError::Error(error)) => return Err(not_laid(&error)),
        },
        // It was cut off before it had one, or somebody took it away.
        Err(_) => None,
    };
    let removed = remove(&root, place);
    drop(locked);
    removed
}

fn remove(root: &Path, place: &[&str]) -> Result<(), NotLaid> {
    let Some(((parent, name), _)) = found(root, place)? else {
        return Ok(());
    };
    let name = CString::new(name).map_err(|_| NotLaid::Refused)?;
    remove_folder_at(&parent, &name).map_err(|error| not_laid(&error))
}

type InParent<'a> = (File, &'a str);

/// The folder at `place` and, before it, the one it lies in with its name there.
fn found<'a>(root: &Path, place: &[&'a str]) -> Result<Option<(InParent<'a>, File)>, NotLaid> {
    let (name, above) = place.split_last().ok_or(NotLaid::Refused)?;
    let folder = open_folder_no_follow(root, FolderOpening::Listable);
    let mut parent = folder.map_err(|_| NotLaid::Refused)?;
    for part in above {
        match opened(&parent, part)? {
            Some(folder) => parent = folder,
            None => return Ok(None),
        }
    }
    Ok(opened(&parent, name)?.map(|folder| ((parent, *name), folder)))
}

fn opened(parent: &File, part: &str) -> Result<Option<File>, NotLaid> {
    match open_folder_at(parent, part, FolderOpening::Listable) {
        Ok(folder) => Ok(Some(folder)),
        Err((Refusal::Missing, _)) => Ok(None),
        Err((Refusal::Link, _)) => Err(NotLaid::ThroughLink),
        Err((_, error)) => Err(not_laid(&error)),
    }
}

fn made_in(root: &Path, place: &[&str]) -> Result<File, NotLaid> {
    let folder = open_folder_no_follow(root, FolderOpening::Listable);
    let mut folder = folder.map_err(|_| NotLaid::Refused)?;
    for part in place {
        folder = folder_in(&folder, part)?;
    }
    Ok(folder)
}

fn folder_in(parent: &File, part: &str) -> Result<File, NotLaid> {
    match rustix::fs::mkdirat(parent, part, Mode::from_bits_truncate(FOLDER_MODE)) {
        Ok(()) | Err(rustix::io::Errno::EXIST) => {}
        Err(error) => return Err(not_laid(&error.into())),
    }
    open_folder_at(parent, part, FolderOpening::Listable).map_err(
        |(refusal, error)| match refusal {
            Refusal::Link => NotLaid::ThroughLink,
            _ => not_laid(&error),
        },
    )
}

fn write_new(folder: &File, part: &str, text: &str) -> Result<File, NotLaid> {
    let mut file = create_new_file_at(folder, part, FILE_MODE).map_err(|error| not_laid(&error))?;
    file.write_all(text.as_bytes())
        .map_err(|error| not_laid(&error))?;
    Ok(file)
}

fn not_laid(error: &io::Error) -> NotLaid {
    match error.kind() {
        io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => NotLaid::NoRoom,
        _ => NotLaid::Refused,
    }
}

#[cfg(test)]
mod tests;
