//! Texts laid as a folder into a repository Git is told to pass over, held for as long as they are read, and
//! taken away again. Every step goes from a folder that is held open, so a link on the way is refused and
//! nothing outside the repository is reached.

use std::ffi::CString;
use std::fs::{File, TryLockError};
use std::io::{self, Read as _, Write as _};
use std::path::{Path, PathBuf};
use std::time::{Duration, UNIX_EPOCH};

use rustix::fs::{AtFlags, FileType, Mode, RawMode};
use rustix::io::Errno;

use crate::directory_handles::{
    FolderOpening, Refusal, create_new_file_at, entry_facts_at, entry_names, move_new_at,
    open_file_at, open_file_facts, open_folder_at, open_folder_no_follow, remove_entry_at,
    remove_folder_at,
};
use crate::real_paths::real_path;

/// Keeps `git add -A` from taking the folder, this file included. It is written first and removed last, so
/// what has files without it is somebody's own.
const MARK: (&str, &str) = (".gitignore", "*\n");
const FOLDER_MODE: RawMode = 0o755;
const FILE_MODE: RawMode = 0o644;
/// When each file laid here says that it was last written. No other writer leaves this, so any other time tells
/// of a file that somebody changed, added, or had before.
const LAID_AT: i64 = 1;
/// What a file is called until it is whole. A full disk or a crash leaves it so, and nobody wrote it but this.
const BEGUN: &str = ".atlas-begun";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotLaid {
    /// A link stands on the way to the place.
    ThroughLink,
    NoRoom,
    /// This program or another still holds what lies there.
    InUse,
    /// What lies there was not laid here, and stays.
    NotOurs,
    /// Somebody wrote in it, so it stays with what they wrote.
    WrittenIn,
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
        if is_laid(&self.root, self.place) {
            let _ = remove_unwritten(&self.root, self.place);
        }
        let _ = self.locked.unlock();
    }
}

/// Lays `texts`, each at its path with `/` between the parts, into a new folder at `place` below `root`.
/// Whoever calls knows that Git tracks nothing there.
pub fn lay_folder<'a>(
    root: &Path,
    place: &'static [&'static str],
    texts: impl IntoIterator<Item = (&'a str, &'a str)>,
) -> Result<LaidFolder, NotLaid> {
    clear_laid(root, place)?;
    let root = real_path(root).map_err(|_| NotLaid::Refused)?;
    let folder = made_in(&root, place)?;
    let mut locked =
        create_new_file_at(&folder, MARK.0, FILE_MODE).map_err(|error| not_laid(&error))?;
    let is_locked = locked.try_lock().is_ok();
    let is_marked = locked
        .write_all(MARK.1.as_bytes())
        .and_then(|()| as_laid(&locked));
    let laid = LaidFolder {
        root,
        place,
        locked,
    };
    if !is_locked {
        return Err(NotLaid::Refused);
    }
    is_marked.map_err(|error| not_laid(&error))?;
    for (path, text) in texts {
        let mut folder = folder.try_clone().map_err(|error| not_laid(&error))?;
        let mut parts = path.split('/').peekable();
        while let Some(part) = parts.next() {
            if parts.peek().is_some() {
                folder = folder_in(&folder, part)?;
            } else {
                write_new(&folder, part, text).map_err(|error| not_laid(&error))?;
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
    let mark = there.and_then(|(_, folder)| mark_in(&folder).ok()?);
    mark.is_some_and(|(_, text)| text == MARK.1)
}

/// Removes what was laid at `place`, unless somebody holds it. The folders above it stay, and so does what
/// was not laid here.
pub fn clear_laid(root: &Path, place: &[&str]) -> Result<(), NotLaid> {
    let root = real_path(root).map_err(|_| NotLaid::Refused)?;
    let Some((_, folder)) = found(&root, place)? else {
        return Ok(());
    };
    let (locked, text) =
        mark_in(&folder)?.map_or_else(|| (None, String::new()), |(file, text)| (Some(file), text));
    // Cut off as it was begun, it holds no more than a part of its mark.
    let is_begun = || Ok(MARK.1.starts_with(&text) && entries_beside_the_mark(&folder)?.is_empty());
    if text != MARK.1 && !is_begun()? {
        return Err(NotLaid::NotOurs);
    }
    let Some(file) = locked else {
        return remove_empty(&root, place);
    };
    file.try_lock().map_err(|error| match error {
        TryLockError::WouldBlock => NotLaid::InUse,
        TryLockError::Error(error) => not_laid(&error),
    })?;
    if !is_the_mark_there(&file, &root, place)? {
        return Err(NotLaid::InUse);
    }
    remove_unwritten(&root, place)
}

/// Holds again what [`lay_folder`] laid, in another process or an earlier run of this one. None where it does not
/// lie there, or somebody holds it.
pub fn hold_laid(root: &Path, place: &'static [&'static str]) -> Option<LaidFolder> {
    let root = real_path(root).ok()?;
    let (_, folder) = found(&root, place).ok()??;
    let (locked, _) = mark_in(&folder).ok()?.filter(|(_, text)| text == MARK.1)?;
    locked.try_lock().ok()?;
    let is_there = is_the_mark_there(&locked, &root, place) == Ok(true);
    is_there.then_some(LaidFolder {
        root,
        place,
        locked,
    })
}

/// Whether nobody removed `mark` and laid a new copy between the look and the lock.
fn is_the_mark_there(mark: &File, root: &Path, place: &[&str]) -> Result<bool, NotLaid> {
    let Some((_, folder)) = found(root, place)? else {
        return Ok(false);
    };
    let held = open_file_facts(mark).map_err(|error| not_laid(&error))?;
    let there = entry_facts_at(&folder, MARK.0);
    Ok(there.is_ok_and(|it| (it.device, it.inode) == (held.device, held.inode)))
}

fn remove_empty(root: &Path, place: &[&str]) -> Result<(), NotLaid> {
    let Some(((parent, name), _)) = found(root, place)? else {
        return Ok(());
    };
    match rustix::fs::unlinkat(&parent, name, AtFlags::REMOVEDIR) {
        Ok(()) | Err(Errno::NOENT) => Ok(()),
        Err(Errno::NOTEMPTY | Errno::EXIST) => Err(NotLaid::InUse),
        Err(error) => Err(not_laid(&error.into())),
    }
}

/// Whether somebody wrote in `folder` since it was laid.
fn is_written_in(folder: &File) -> io::Result<bool> {
    for name in entry_names(folder)? {
        let name = name?;
        let facts = entry_facts_at(folder, name.as_c_str())?;
        let is_written = if facts.kind == FileType::Directory {
            let below = open_folder_at(folder, name.as_c_str(), FolderOpening::Listable);
            is_written_in(&below.map_err(|(_, error)| error)?)?
        } else {
            (facts.modified_seconds, facts.modified_nanoseconds) != (LAID_AT, 0)
                && name.as_bytes() != BEGUN.as_bytes()
        };
        if is_written {
            return Ok(true);
        }
    }
    Ok(false)
}

fn remove_unwritten(root: &Path, place: &[&str]) -> Result<(), NotLaid> {
    if let Some((_, folder)) = found(root, place)?
        && !entries_beside_the_mark(&folder)?.is_empty()
        && is_written_in(&folder).map_err(|error| not_laid(&error))?
    {
        return Err(NotLaid::WrittenIn);
    }
    remove(root, place)
}

/// The mark of `folder` with as much of its text as tells it from another file by that name.
fn mark_in(folder: &File) -> Result<Option<(File, String)>, NotLaid> {
    let file = match open_file_at(folder, MARK.0) {
        Ok(file) => file,
        Err((Refusal::Missing, _)) => return Ok(None),
        Err(_) => return Err(NotLaid::NotOurs),
    };
    let mut text = String::new();
    let read = (&file)
        .take(MARK.1.len() as u64 + 1)
        .read_to_string(&mut text);
    read.map_err(|_| NotLaid::NotOurs)?;
    Ok(Some((file, text)))
}

fn entries_beside_the_mark(folder: &File) -> Result<Vec<CString>, NotLaid> {
    let names = entry_names(folder).and_then(Iterator::collect::<io::Result<Vec<_>>>);
    let mut names = names.map_err(|error| not_laid(&error))?;
    names.retain(|name| name.as_bytes() != MARK.0.as_bytes());
    Ok(names)
}

fn remove(root: &Path, place: &[&str]) -> Result<(), NotLaid> {
    let Some(((parent, name), folder)) = found(root, place)? else {
        return Ok(());
    };
    for entry in entries_beside_the_mark(&folder)? {
        remove_entry_at(&folder, &entry).map_err(|error| not_laid(&error))?;
    }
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
        Ok(()) | Err(Errno::EXIST) => {}
        Err(error) => return Err(not_laid(&error.into())),
    }
    open_folder_at(parent, part, FolderOpening::Listable).map_err(
        |(refusal, error)| match refusal {
            Refusal::Link => NotLaid::ThroughLink,
            _ => not_laid(&error),
        },
    )
}

fn write_new(folder: &File, part: &str, text: &str) -> io::Result<()> {
    let mut file = create_new_file_at(folder, BEGUN, FILE_MODE)?;
    file.write_all(text.as_bytes())?;
    as_laid(&file)?;
    let [begun, part] = [BEGUN, part].map(CString::new);
    move_new_at(folder, &begun?, &part?)
}

fn as_laid(file: &File) -> io::Result<()> {
    file.set_modified(UNIX_EPOCH + Duration::from_secs(LAID_AT.unsigned_abs()))
}

fn not_laid(error: &io::Error) -> NotLaid {
    match error.kind() {
        io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => NotLaid::NoRoom,
        _ => NotLaid::Refused,
    }
}

#[cfg(test)]
mod tests;
