//! A copy laid into a worktree, and taken away again. Every step goes from a folder that is held open, so a
//! link on the way is refused and nothing outside the worktree is reached.

use std::ffi::CString;
use std::fs::{File, TryLockError};
use std::io::{self, Write as _};
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, Instant};

use confined_files::directory_handles::{
    FolderOpening, Refusal, create_new_file_at, open_file_at, open_folder_at,
    open_folder_no_follow, remove_folder_at,
};
use confined_files::real_path;
use rustix::fs::Mode;

use crate::PLACE;
use crate::rules::Rules;

/// Keeps `git add -A` from taking the copy, this file included.
const IGNORED: (&str, &str) = (".gitignore", "*\n");
const FOLDER_MODE: u16 = 0o755;
const FILE_MODE: u16 = 0o644;

/// How long a start waits for the agent before it to let go of its copy.
const LETS_GO_WITHIN: Duration = Duration::from_secs(3);
const LOOKS_AGAIN: Duration = Duration::from_millis(20);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotLaid {
    /// A link stands on the way to the place.
    ThroughLink,
    NoRoom,
    /// An agent, of this Atlas or another, still reads a copy there.
    InUse,
    Refused,
}

/// A copy that lies in a worktree. It goes with this, and as long as this stands nobody else removes it.
#[derive(Debug)]
pub struct Laid {
    worktree: PathBuf,
    /// The first file of the copy.
    locked: File,
}

impl Drop for Laid {
    fn drop(&mut self) {
        // What stays is removed before the task is next shown.
        let _ = remove(&self.worktree);
        let _ = self.locked.unlock();
    }
}

/// Lays `rules` into `worktree` in place of what an earlier run left there. Whoever calls knows that Git
/// tracks nothing at [`PLACE`].
pub fn lay(worktree: &Path, rules: &Rules) -> Result<Laid, NotLaid> {
    let worktree = real_path(worktree).map_err(|_| NotLaid::Refused)?;
    let until = Instant::now() + LETS_GO_WITHIN;
    loop {
        match clear_left(&worktree) {
            Err(NotLaid::InUse) if Instant::now() < until => thread::sleep(LOOKS_AGAIN),
            cleared => break cleared?,
        }
    }
    let place = place_in(&worktree)?;
    let locked = write_new(&place, IGNORED.0, IGNORED.1)?;
    let is_locked = locked.try_lock().is_ok();
    let laid = Laid { worktree, locked };
    if !is_locked {
        return Err(NotLaid::Refused);
    }
    for (path, text) in rules.files() {
        let mut folder = place.try_clone().map_err(not_laid)?;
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

/// Removes the copy a run left in `worktree`, if one did and no agent reads it. The folders it lies in stay.
pub fn clear_left(worktree: &Path) -> Result<(), NotLaid> {
    let worktree = real_path(worktree).map_err(|_| NotLaid::Refused)?;
    let Some((_, copy)) = found(&worktree)? else {
        return Ok(());
    };
    let locked = match open_file_at(&copy, IGNORED.0) {
        Ok(file) => match file.try_lock() {
            Ok(()) => Some(file),
            Err(TryLockError::WouldBlock) => return Err(NotLaid::InUse),
            Err(TryLockError::Error(error)) => return Err(not_laid(error)),
        },
        // It was cut off before it had one, or somebody took it away.
        Err(_) => None,
    };
    let removed = remove(&worktree);
    drop(locked);
    removed
}

fn remove(worktree: &Path) -> Result<(), NotLaid> {
    let Some((rules, _)) = found(worktree)? else {
        return Ok(());
    };
    let name = CString::new(PLACE[2]).map_err(|_| NotLaid::Refused)?;
    remove_folder_at(&rules, &name).map_err(not_laid)
}

/// The folder of the rules and the copy in it.
fn found(worktree: &Path) -> Result<Option<(File, File)>, NotLaid> {
    let folder = open_folder_no_follow(worktree, FolderOpening::Listable);
    let mut parent = folder.map_err(|_| NotLaid::Refused)?;
    let [settings, rules, copy] = PLACE;
    for part in [settings, rules] {
        match opened(&parent, part)? {
            Some(folder) => parent = folder,
            None => return Ok(None),
        }
    }
    Ok(opened(&parent, copy)?.map(|copy| (parent, copy)))
}

fn opened(parent: &File, part: &str) -> Result<Option<File>, NotLaid> {
    match open_folder_at(parent, part, FolderOpening::Listable) {
        Ok(folder) => Ok(Some(folder)),
        Err((Refusal::Missing, _)) => Ok(None),
        Err((Refusal::Link, _)) => Err(NotLaid::ThroughLink),
        Err((_, error)) => Err(not_laid(error)),
    }
}

fn place_in(worktree: &Path) -> Result<File, NotLaid> {
    let folder = open_folder_no_follow(worktree, FolderOpening::Listable);
    let mut folder = folder.map_err(|_| NotLaid::Refused)?;
    for part in PLACE {
        folder = folder_in(&folder, part)?;
    }
    Ok(folder)
}

fn folder_in(parent: &File, part: &str) -> Result<File, NotLaid> {
    match rustix::fs::mkdirat(parent, part, Mode::from_bits_truncate(FOLDER_MODE)) {
        Ok(()) | Err(rustix::io::Errno::EXIST) => {}
        Err(error) => return Err(not_laid(error.into())),
    }
    open_folder_at(parent, part, FolderOpening::Listable).map_err(
        |(refusal, error)| match refusal {
            Refusal::Link => NotLaid::ThroughLink,
            _ => not_laid(error),
        },
    )
}

fn write_new(folder: &File, part: &str, text: &str) -> Result<File, NotLaid> {
    let mut file = create_new_file_at(folder, part, FILE_MODE).map_err(not_laid)?;
    file.write_all(text.as_bytes()).map_err(not_laid)?;
    Ok(file)
}

fn not_laid(error: io::Error) -> NotLaid {
    match error.kind() {
        io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => NotLaid::NoRoom,
        _ => NotLaid::Refused,
    }
}

#[cfg(test)]
mod tests;
