//! The person's files that Git would take away without a word where it puts every tracked file back as
//! committed: an edit it was told not to look at, and a file in the place of a committed folder. Each
//! gets a second name in Git's folder for as long as Git runs. That needs no room on a full disk, which
//! is one reason for Git to give a merge up, and the text outlives Atlas.
//!
//! Both names are one file, so what a program writes into it meanwhile is in both. One that saves a new
//! file in its place has that place, and the older text is never put over it.

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::fs::{self, File, Permissions, TryLockError};
use std::io::{ErrorKind, Read as _, Result as IoResult, Write as _};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

use atlas_contract::coded_error::coded;
use serde::Serialize;

use super::held_files::{HeldFiles, bytes_of, folders_of, path_of, readable};
use super::runner::{file_names, run_git};
use super::unseen_edits::unseen_edits;

#[cfg(test)]
mod tests;

/// A text of the person's that is not at its place.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeptText {
    /// Its file, from the top of the repository. Empty where the list of names was cut off with the press,
    /// so that only the text itself tells.
    pub name: String,
    /// The file that holds it, in Git's folder.
    pub held_by: String,
}

pub struct SecondNames<'a> {
    top: &'a Path,
    /// `None` where no file needs one.
    folder: Option<Folder>,
    /// Git puts the tracked files back also in a merge that goes well.
    pub sets_aside: bool,
    /// The rights of each folder on the way to one, which Git may take away with the last file in it.
    rights: BTreeMap<Vec<u8>, Permissions>,
}

/// Clears away what presses that were cut off left and nobody needs, and tells of each text that is
/// not at its place. `is_safe` answers for each [noted](SecondNames::note_edits) commit whether its
/// edits are where the person finds them; the note stays until they are.
pub fn left_before(top: &Path, is_safe: impl FnMut(&str) -> bool) -> Result<Vec<KeptText>, String> {
    Ok(clear_earlier(top, &place_in_git(top)?, is_safe))
}

/// The start of each such folder's path, in Git's folder.
fn place_in_git(top: &Path) -> Result<PathBuf, String> {
    let in_git = run_git(top, &["rev-parse", "--git-path", PREFIX])?;
    if in_git.success {
        Ok(top.join(in_git.stdout.trim()))
    } else {
        Err(failed(in_git.stderr.trim()))
    }
}

fn failed(error: impl std::fmt::Display) -> String {
    coded("git-command-failed", error)
}

impl<'a> SecondNames<'a> {
    /// Gives each of `names` a second name; one that ends in `/` stands for the files in that folder. A
    /// file that is locked gets none, since Git takes it away no more than it can be linked. The inner
    /// error names those this disk gives none.
    pub fn of(
        top: &'a Path,
        names: Vec<Vec<u8>>,
        sets_aside: bool,
    ) -> Result<Result<Self, Vec<Vec<u8>>>, String> {
        let mut held = Self {
            top,
            folder: None,
            sets_aside,
            rights: BTreeMap::new(),
        };
        let mut names = files_of(top, names).map_err(failed)?;
        names.retain(|name| !is_locked(&top.join(path_of(name))));
        if names.is_empty() {
            return Ok(Ok(held));
        }
        for above in names.iter().flat_map(|name| folders_of(name)) {
            if !held.rights.contains_key(above)
                && let Ok(folder) = fs::metadata(top.join(path_of(above)))
            {
                held.rights.insert(above.to_vec(), folder.permissions());
            }
        }
        let folder = Folder::make(&place_in_git(top)?, names).map_err(failed)?;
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
        folder.close();
        Ok(Err(without))
    }

    /// Notes, for whoever comes after a press that was cut off, that the edits Git can see are in `commit`,
    /// which nothing else names. The note goes with [`Self::close`].
    pub fn note_edits(&mut self, commit: &str) -> Result<(), String> {
        if self.folder.is_none() {
            let folder = Folder::make(&place_in_git(self.top)?, Vec::new()).map_err(failed)?;
            self.folder = Some(folder);
        }
        let noted = self.folder.as_ref().map(|it| it.path.join(EDITS));
        noted.map_or(Ok(()), |note| fs::write(note, commit).map_err(failed))
    }

    /// Takes away what nobody needs any more. Only once the noted edits are where the person finds them;
    /// one that is left open is told by the next press.
    pub fn close(self) {
        if let Some(folder) = self.folder {
            let _ = fs::remove_file(folder.path.join(EDITS));
            folder.close();
        }
    }

    /// Once Git ended: puts each file back that it took away or wrote over. The answer names what found
    /// no place, and stays under its second name.
    pub fn put_back(&self, went_well: bool) -> Vec<KeptText> {
        let Some(folder) = &self.folder else {
            return Vec::new();
        };
        if went_well && !self.sets_aside {
            // Git put nothing back. What changed meanwhile, the person's own programs did.
            return folder.let_go(|_, _| true);
        }
        let committed = Committed::read(self.top);
        let is_git_s = |name: &[u8]| committed.as_ref().is_ok_and(|it| it.has(name));
        let made = RefCell::new(Vec::new());
        let kept = folder.let_go(|name, second| {
            give_back(self.top, name, second, is_git_s, &mut made.borrow_mut())
        });
        // Last, since they may close a folder; the one inside another first.
        for folder in made.into_inner().iter().rev() {
            if let Some(rights) = self.rights.get(folder) {
                let _ = fs::set_permissions(self.top.join(path_of(folder)), rights.clone());
            }
        }
        kept
    }
}

const PREFIX: &str = "atlas-second-names";
/// The names, each behind a NUL. Whoever holds the lock on it is at work.
const NAMES: &str = "names";
/// The commit that holds the edits Git can see, for as long as nothing else names it.
const EDITS: &str = "edits";

/// Second names in Git's folder: the file `n` is the one of the name `n`.
struct Folder {
    path: PathBuf,
    names: Vec<Vec<u8>>,
    /// `None` where the list is gone, with whoever wrote it.
    lock: Option<File>,
}

impl Folder {
    /// The names are written before the first link, so a link has one unless the disk lost it. A folder of
    /// this name is one that an earlier process of this number left.
    fn make(in_git: &Path, names: Vec<Vec<u8>>) -> IoResult<Self> {
        static MADE: AtomicU32 = AtomicU32::new(0);
        let path = loop {
            let made = MADE.fetch_add(1, Ordering::Relaxed);
            let path = in_git.with_file_name(format!("{PREFIX}-{}-{made}", std::process::id()));
            match fs::create_dir(&path) {
                Ok(()) => break path,
                Err(error) if error.kind() == ErrorKind::AlreadyExists => {}
                Err(error) => return Err(error),
            }
        };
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
            Ok(lock) => Ok(Self {
                path,
                names,
                lock: Some(lock),
            }),
            Err(error) => {
                let _ = fs::remove_file(path.join(NAMES));
                let _ = fs::remove_dir(&path);
                Err(error)
            }
        }
    }

    /// One that is there; `None` where a press is at work with it. A list that is gone or was cut short,
    /// as when the power went, names fewer files than there are.
    fn open(path: PathBuf) -> Option<Self> {
        let mut lock = File::open(path.join(NAMES)).ok();
        let mut all = Vec::new();
        if let Some(lock) = &mut lock {
            if matches!(lock.try_lock(), Err(TryLockError::WouldBlock)) {
                return None;
            }
            let _ = lock.read_to_end(&mut all);
        }
        let mut names: Vec<Vec<u8>> = all.split(|byte| *byte == 0).map(<[u8]>::to_vec).collect();
        // Each name ends in a NUL; what follows the last is part of one.
        names.pop();
        Some(Self { path, names, lock })
    }

    /// The numbers of the files in it, whether the list names them or not.
    fn numbers(&self) -> IoResult<Vec<usize>> {
        let mut numbers = Vec::new();
        for entry in fs::read_dir(&self.path)? {
            numbers.extend(entry?.file_name().to_string_lossy().parse::<usize>().ok());
        }
        numbers.sort_unstable();
        Ok(numbers)
    }

    fn second(&self, at: usize) -> PathBuf {
        self.path.join(at.to_string())
    }

    fn noted_edits(&self) -> Option<String> {
        fs::read_to_string(self.path.join(EDITS)).ok()
    }

    /// Takes away each second name that `needs_none` says is not needed, and answers with the others.
    fn let_go(&self, needs_none: impl Fn(&[u8], &Path) -> bool) -> Vec<KeptText> {
        let mut kept = Vec::new();
        let all = || (0..self.names.len()).collect();
        let numbers = self.numbers().unwrap_or_else(|_| all());
        for at in numbers {
            let second = self.second(at);
            // The disk may give back zeros for what it had not written yet.
            let name = self.names.get(at).filter(|name| !name.is_empty());
            // One that was put back by a rename is gone already.
            let is_gone = || match fs::remove_file(&second) {
                Err(error) => error.kind() == ErrorKind::NotFound,
                Ok(()) => true,
            };
            if !name.is_some_and(|name| needs_none(name, &second)) || !is_gone() {
                kept.push(KeptText {
                    name: name.map_or_default(|name| readable(name)),
                    held_by: second.display().to_string(),
                });
            }
        }
        kept
    }

    /// Takes the folder away, unless a text or a note is in it.
    fn close(self) {
        let is_needed = |numbers: &Vec<_>| !numbers.is_empty();
        if self.numbers().as_ref().map_or(true, is_needed) || self.noted_edits().is_some() {
            return;
        }
        // Windows deletes no file that is open.
        drop(self.lock);
        let _ = fs::remove_file(self.path.join(NAMES));
        let _ = fs::remove_dir(&self.path);
    }
}

/// Takes away what presses that were cut off left beside `in_git`, where the file still stands with the
/// same text. The others stay, and are told.
fn clear_earlier(
    top: &Path,
    in_git: &Path,
    mut is_safe: impl FnMut(&str) -> bool,
) -> Vec<KeptText> {
    let entries = in_git.parent().and_then(|folder| fs::read_dir(folder).ok());
    let mut kept = Vec::new();
    for entry in entries.into_iter().flatten().flatten() {
        let name = entry.file_name();
        if !name.to_string_lossy().starts_with(PREFIX) {
            continue;
        }
        if let Some(folder) = Folder::open(entry.path()) {
            let noted = folder.noted_edits();
            let has_nothing = folder.numbers().is_ok_and(|numbers| numbers.is_empty());
            if noted.is_none() && has_nothing && folder.names.is_empty() {
                // One that is being made.
                continue;
            }
            let stands =
                |name: &[u8], second: &Path| has_one_text(second, &top.join(path_of(name)));
            kept.extend(folder.let_go(stands));
            if noted.is_some_and(|commit| is_safe(&commit)) {
                let _ = fs::remove_file(folder.path.join(EDITS));
            }
            folder.close();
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

/// As the Finder locks a file: nothing replaces, moves or deletes it, and it takes no second name.
#[cfg(target_os = "macos")]
fn is_locked(path: &Path) -> bool {
    use std::os::macos::fs::MetadataExt;
    /// `UF_IMMUTABLE`, `UF_APPEND`, `SF_IMMUTABLE` and `SF_APPEND` of `chflags(2)`.
    const LOCKS: u32 = 0x2 | 0x4 | 0x2_0000 | 0x4_0000;
    fs::symlink_metadata(path).is_ok_and(|stands| stands.st_flags() & LOCKS != 0)
}

#[cfg(not(target_os = "macos"))]
fn is_locked(_: &Path) -> bool {
    false
}

/// Whether the file is at its place, or was put there. What another program wrote there keeps it. Adds
/// each folder it had to make to `made`.
fn give_back(
    top: &Path,
    name: &[u8],
    second: &Path,
    is_git_s: impl Fn(&[u8]) -> bool,
    made: &mut Vec<Vec<u8>>,
) -> bool {
    let place = top.join(path_of(name));
    if has_one_text(second, &place) {
        return true;
    }
    // Git's file may also stand where one of its folders was.
    for above in folders_of(name) {
        let path = top.join(path_of(above));
        if is_file(&path) && is_git_s(above) {
            let _ = fs::remove_file(path);
        }
    }
    if is_file(&place) && is_git_s(name) {
        // The place is never empty this way.
        return fs::rename(second, &place).is_ok();
    }
    for above in folders_of(name) {
        if fs::create_dir(top.join(path_of(above))).is_ok() {
            made.push(above.to_vec());
        }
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
