//! The person's files that Git would take away without a word where it puts every tracked file back as
//! committed: an edit it was told not to look at, and a file in the place of a committed folder. Each
//! gets a second name in Git's folder for as long as Git runs. That needs no room on a full disk, which
//! is one reason for Git to give a merge up, and the text outlives Atlas.
//!
//! Both names are one file, so what a program writes into it meanwhile is in both. One that saves a new
//! file in its place has that place, and the older text is never put over it.

use std::fs::{self, File};
use std::io::{ErrorKind, Read as _, Result as IoResult, Write as _};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

use atlas_contract::coded_error::coded;
use serde::Serialize;

use super::held_files::{HeldFiles, bytes_of, path_of, readable};
use super::runner::{file_names, run_git};
use super::unseen_edits::unseen_edits;

#[cfg(test)]
mod tests;

/// A text of the person's that is not at its place.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeptText {
    /// Its file, from the top of the repository.
    pub name: String,
    /// The file that holds it, in Git's folder.
    pub held_by: String,
}

pub struct SecondNames<'a> {
    top: &'a Path,
    /// `None` where no file needs one.
    folder: Option<Folder>,
    /// Git puts the tracked files back also in a merge that goes well.
    sets_aside: bool,
    /// What presses that were cut off left, and is not at its place.
    pub earlier: Vec<KeptText>,
}

impl<'a> SecondNames<'a> {
    /// Gives each of `names` a second name; one that ends in `/` stands for the files in that folder. The
    /// inner error names those this disk gives none. First it clears away what a press that was cut off
    /// left and nobody needs.
    pub fn of(
        top: &'a Path,
        names: Vec<Vec<u8>>,
        sets_aside: bool,
    ) -> Result<Result<Self, Vec<Vec<u8>>>, String> {
        static MADE: AtomicU32 = AtomicU32::new(0);
        let failed = |error| coded("git-command-failed", error);
        let in_git = run_git(top, &["rev-parse", "--git-path", PREFIX])?;
        if !in_git.success {
            return Err(failed(in_git.stderr.trim().to_string()));
        }
        let in_git = top.join(in_git.stdout.trim());
        let earlier = clear_earlier(top, &in_git);
        let mut held = Self {
            top,
            folder: None,
            sets_aside,
            earlier,
        };
        let names = files_of(top, names).map_err(|error| failed(error.to_string()))?;
        if names.is_empty() {
            return Ok(Ok(held));
        }
        let made = MADE.fetch_add(1, Ordering::Relaxed);
        let path = in_git.with_file_name(format!("{PREFIX}-{}-{made}", std::process::id()));
        let folder = Folder::make(path, names).map_err(|error| failed(error.to_string()))?;
        let each = folder.names.iter().enumerate();
        let has_none = |(at, name): &(usize, &Vec<u8>)| {
            fs::hard_link(top.join(path_of(name)), folder.second(*at)).is_err()
        };
        let without: Vec<_> = each
            .filter(has_none)
            .map(|(_, name)| name.clone())
            .collect();
        if without.is_empty() {
            held.folder = Some(folder);
            return Ok(Ok(held));
        }
        // Git has not run, so every file is at its place still.
        folder.let_go(|_, _| true);
        Ok(Err(without))
    }

    /// Once Git ended: puts each file back that it took away or wrote over. The answer names what found
    /// no place, and stays under its second name.
    pub fn put_back(self, went_well: bool) -> Vec<KeptText> {
        let Some(folder) = self.folder else {
            return Vec::new();
        };
        if went_well && !self.sets_aside {
            // Git put nothing back. What changed meanwhile, the person's own programs did.
            return folder.let_go(|_, _| true);
        }
        let committed = Committed::read(self.top);
        let is_git_s = |name: &[u8]| committed.as_ref().is_ok_and(|it| it.has(name));
        folder.let_go(|name, second| give_back(self.top, name, second, is_git_s))
    }
}

const PREFIX: &str = "atlas-second-names";
/// The names, each behind a NUL. Whoever holds the lock on it is at work.
const NAMES: &str = "names";

/// Second names in Git's folder: the file `n` is the one of the name `n`.
struct Folder {
    path: PathBuf,
    names: Vec<Vec<u8>>,
    lock: File,
}

impl Folder {
    /// The names are written before the first link, so a link always has one.
    fn make(path: PathBuf, names: Vec<Vec<u8>>) -> IoResult<Self> {
        fs::create_dir(&path)?;
        let written = File::options()
            .read(true)
            .write(true)
            .create_new(true)
            .open(path.join(NAMES));
        let written = written.and_then(|mut lock| {
            lock.lock()?;
            let all: Vec<u8> = names
                .iter()
                .flat_map(|it| [it, &b"\0"[..]].concat())
                .collect();
            lock.write_all(&all).map(|()| lock)
        });
        match written {
            Ok(lock) => Ok(Self { path, names, lock }),
            Err(error) => {
                let _ = fs::remove_file(path.join(NAMES));
                let _ = fs::remove_dir(&path);
                Err(error)
            }
        }
    }

    /// One that is there; `None` where a press is at work with it.
    fn open(path: PathBuf) -> Option<Self> {
        let mut lock = File::open(path.join(NAMES)).ok()?;
        lock.try_lock().ok()?;
        let mut all = Vec::new();
        lock.read_to_end(&mut all).ok()?;
        let mut names: Vec<Vec<u8>> = all.split(|byte| *byte == 0).map(<[u8]>::to_vec).collect();
        // The list ends in a NUL.
        names.pop();
        Some(Self { path, names, lock })
    }

    fn second(&self, at: usize) -> PathBuf {
        self.path.join(at.to_string())
    }

    /// Takes away each second name that `needs_none` says is not needed, and answers with the others. The
    /// folder goes with the last.
    fn let_go(self, needs_none: impl Fn(&[u8], &Path) -> bool) -> Vec<KeptText> {
        let mut kept = Vec::new();
        for (at, name) in self.names.iter().enumerate() {
            let second = self.second(at);
            if fs::symlink_metadata(&second).is_err() {
                continue;
            }
            // One that was put back by a rename is gone already.
            let is_gone = || match fs::remove_file(&second) {
                Err(error) => error.kind() == ErrorKind::NotFound,
                Ok(()) => true,
            };
            if !needs_none(name, &second) || !is_gone() {
                kept.push(KeptText {
                    name: readable(name),
                    held_by: second.display().to_string(),
                });
            }
        }
        if kept.is_empty() {
            // Windows deletes no file that is open.
            drop(self.lock);
            let _ = fs::remove_file(self.path.join(NAMES));
            let _ = fs::remove_dir(&self.path);
        }
        kept
    }
}

/// Takes away what presses that were cut off left beside `in_git`, where the file still stands with the
/// same text. The others stay, and are told.
fn clear_earlier(top: &Path, in_git: &Path) -> Vec<KeptText> {
    let entries = in_git.parent().and_then(|folder| fs::read_dir(folder).ok());
    let mut kept = Vec::new();
    for entry in entries.into_iter().flatten().flatten() {
        let name = entry.file_name();
        if !name.to_string_lossy().starts_with(PREFIX) {
            continue;
        }
        if let Some(folder) = Folder::open(entry.path()) {
            let stands =
                |name: &[u8], second: &Path| has_one_text(second, &top.join(path_of(name)));
            kept.extend(folder.let_go(stands));
        }
    }
    kept
}

/// `names`, with the files in it for each folder.
fn files_of(top: &Path, mut names: Vec<Vec<u8>>) -> IoResult<Vec<Vec<u8>>> {
    let mut files = Vec::new();
    while let Some(name) = names.pop() {
        if !name.ends_with(b"/") {
            files.push(name);
            continue;
        }
        for entry in fs::read_dir(top.join(path_of(&name)))? {
            let entry = entry?;
            let mut below = [&name[..], &bytes_of(&entry.file_name())].concat();
            if entry.file_type()?.is_dir() {
                below.push(b'/');
            }
            names.push(below);
        }
    }
    Ok(files)
}

/// Whether the file is at its place, or was put there. What another program wrote there keeps it.
fn give_back(top: &Path, name: &[u8], second: &Path, is_git_s: impl Fn(&[u8]) -> bool) -> bool {
    let place = top.join(path_of(name));
    if has_one_text(second, &place) {
        return true;
    }
    // Git's file may also stand where one of its folders was.
    let ends = name.iter().enumerate().filter(|(_, byte)| **byte == b'/');
    for above in ends.filter_map(|(end, _)| name.get(..end)) {
        let path = top.join(path_of(above));
        if is_file(&path) && is_git_s(above) {
            let _ = fs::remove_file(path);
        }
    }
    if is_file(&place) && is_git_s(name) {
        // The place is never empty this way.
        return fs::rename(second, &place).is_ok();
    }
    if let Some(folder) = place.parent() {
        let _ = fs::create_dir_all(folder);
    }
    // This takes no place that is taken.
    fs::hard_link(second, &place).is_ok()
}

fn is_file(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|stands| !stands.is_dir())
}

/// Which files are as Git puts them back.
struct Committed<'a> {
    held: HeldFiles<'a>,
    /// Those that are not, with the ones Git was told not to look at.
    changed: Vec<Vec<u8>>,
}

impl<'a> Committed<'a> {
    fn read(top: &'a Path) -> Result<Self, String> {
        let differ = ["diff", "--name-only", "-z", "--no-renames", "HEAD", "--"];
        let changed = [file_names(top, &differ)?, unseen_edits(top, ".")?].concat();
        let held = HeldFiles::of(top);
        Ok(Self { held, changed })
    }

    fn has(&self, name: &[u8]) -> bool {
        let is_changed = self.changed.iter().any(|changed| changed == name);
        !is_changed && self.held.holds(name) == Ok(true)
    }
}

/// Whether both are one file, or hold the same.
fn has_one_text(one: &Path, other: &Path) -> bool {
    let (Ok(first), Ok(second)) = (fs::symlink_metadata(one), fs::symlink_metadata(other)) else {
        return false;
    };
    if is_one_file(&first, &second) {
        return true;
    }
    if first.is_symlink() || second.is_symlink() {
        return matches!((fs::read_link(one), fs::read_link(other)), (Ok(one), Ok(other)) if one == other);
    }
    first.is_file()
        && second.is_file()
        && first.len() == second.len()
        && matches!((fs::read(one), fs::read(other)), (Ok(one), Ok(other)) if one == other)
}

#[cfg(unix)]
fn is_one_file(one: &fs::Metadata, other: &fs::Metadata) -> bool {
    use std::os::unix::fs::MetadataExt;
    (one.dev(), one.ino()) == (other.dev(), other.ino())
}

/// The standard library tells no sign of it here.
#[cfg(not(unix))]
fn is_one_file(_: &fs::Metadata, _: &fs::Metadata) -> bool {
    false
}
