//! The person's files that Git would take away without a word where it puts every tracked file back as
//! committed: an edit it was told not to look at, and a file in the place of a committed folder. Each
//! gets a second name in Git's folder for as long as Git runs. That needs no room on a full disk, which
//! is one reason for Git to give a merge up, and the text outlives Atlas.
//!
//! Both names are one file, so what a program writes into it meanwhile is in both. One that saves a new
//! file in its place has that place, and the older text is never put over it.

use std::collections::BTreeMap;
use std::fs::{self, File, Permissions, TryLockError};
use std::io::{ErrorKind, Read as _, Result as IoResult, Write as _};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, SystemTime};

use crate::classify::refused_by_git;
use atlas_contract::coded_error::coded;
use serde::Serialize;

use super::held_files::{HeldFiles, bytes_of, folders_of, path_of, readable, shown_path};
use super::runner::{file_names, run_git};
use super::unseen_edits::unseen_edits;

#[cfg(test)]
mod tests;

/// A text of the person's that is not at its place.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeptText {
    /// Its file, from the top of the repository. Empty where only the file that holds it tells: the list of
    /// names was cut off with the press, or it is a note of where edits are that nobody can follow.
    pub name: String,
    /// The file that holds it, in Git's folder.
    pub held_by: String,
    /// `held_by` is such a note, and no text of a file.
    pub is_note: bool,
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
/// not at its place. `where_are` answers for each [noted](SecondNames::note_edits) commit where its edits
/// are; the note stays until the person finds them. One that says nothing any more is told like a text
/// whose name is lost, by its own place, until somebody takes it away. `is_left` answers for the
/// [noted](SecondNames::note_brought) trees of a merge whether a file of one still lies about.
pub fn left_before(
    top: &Path,
    where_are: impl FnMut(&str) -> NotedEdits,
    is_left: impl Fn(&[String]) -> bool,
) -> Result<Vec<KeptText>, String> {
    Ok(clear_earlier(top, &place_in_git(top)?, where_are, is_left))
}

/// What presses that were cut off noted, for a look that changes nothing.
#[derive(Debug, Default)]
pub struct Noted {
    /// Commits with edits.
    pub edits: Vec<String>,
    /// The trees that merges were to bring.
    pub brought: Vec<String>,
}

impl Noted {
    pub fn read(top: &Path) -> Result<Self, String> {
        let mut noted = Self::default();
        for folder in folders_beside(&place_in_git(top)?).filter_map(Folder::open) {
            noted.edits.extend(folder.noted(EDITS));
            noted.brought.extend(folder.brought());
        }
        Ok(noted)
    }
}

/// What came of the edits a note names.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotedEdits {
    /// In the folder or on the list of stashes.
    Found,
    /// In that commit alone.
    InCommit,
    /// The note names no commit, or one that is gone.
    Unknown,
}

/// The start of each such folder's path, in Git's folder.
fn place_in_git(top: &Path) -> Result<PathBuf, String> {
    let in_git = run_git(top, &["rev-parse", "--git-path", PREFIX])?;
    if in_git.success {
        Ok(top.join(in_git.stdout.trim()))
    } else {
        Err(refused_by_git(&in_git.stderr))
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
        self.note(EDITS, commit)
    }

    /// Notes the trees a merge is to bring, for whoever comes after it was cut off or given up: a file
    /// Git leaves behind then is told from the person's by its text.
    pub fn note_brought(&mut self, trees: &[&str]) -> Result<(), String> {
        self.note(BROUGHT, &trees.join("\n"))
    }

    fn note(&mut self, name: &str, text: &str) -> Result<(), String> {
        if self.folder.is_none() {
            let folder = Folder::make(&place_in_git(self.top)?, Vec::new()).map_err(failed)?;
            self.folder = Some(folder);
        }
        let folder = self.folder.as_ref();
        folder.map_or(Ok(()), |it| it.note(name, text).map_err(failed))
    }

    /// Takes away what nobody needs any more. Only once the noted edits are where the person finds them;
    /// one that is left open is told by the next press.
    pub fn close(self) {
        if let Some(folder) = &self.folder {
            let _ = fs::remove_file(folder.path.join(BROUGHT));
        }
        self.close_but_brought();
    }

    /// [`Self::close`] for a merge that left files behind: what it was to bring stays noted.
    pub fn close_but_brought(self) {
        if let Some(folder) = self.folder {
            let _ = fs::remove_file(folder.path.join(EDITS));
            folder.close();
        }
    }

    /// Once Git ended: puts each file back that it took away or wrote over. The answer names what found
    /// no place, and stays under its second name; and what another program saved in such a place in the
    /// very moment, which stays beside them.
    pub fn put_back(&self, went_well: bool) -> Vec<KeptText> {
        let Some(folder) = &self.folder else {
            return Vec::new();
        };
        if went_well && !self.sets_aside {
            // Git put nothing back. What changed meanwhile, the person's own programs did.
            return folder.let_go(|_, _| true);
        }
        let mut back = GivesBack {
            top: self.top,
            folder,
            committed: Committed::read(self.top, &folder.names),
            next: folder.names.len(),
            made: Vec::new(),
            saved: Vec::new(),
        };
        let mut kept = folder.let_go(|name, second| back.give_back(name, second));
        kept.append(&mut back.saved);
        // Last, since they may close a folder; the one inside another first.
        for folder in back.made.iter().rev() {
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
/// The trees a merge was to bring, one a line.
const BROUGHT: &str = "brought";
/// A note until it is whole.
const UNNAMED: &str = "note.new";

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
            // A look has it for no longer than it reads.
            let is_taken = || matches!(lock.try_lock(), Err(TryLockError::WouldBlock));
            let mut waits = [5, 10, 20].into_iter();
            while is_taken() {
                std::thread::sleep(Duration::from_millis(waits.next()?));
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

    /// On the disk before Git begins, whole and under its name, also where the power goes.
    fn note(&self, name: &str, text: &str) -> IoResult<()> {
        let unnamed = self.path.join(UNNAMED);
        let mut note = File::create(&unnamed)?;
        note.write_all(text.as_bytes())?;
        note.sync_all()?;
        fs::rename(unnamed, self.path.join(name))?;
        for folder in [Some(&*self.path), self.path.parent()] {
            sync_folder(folder.unwrap_or(&self.path))?;
        }
        Ok(())
    }

    /// `None` where there is no note, and an empty one where it cannot be read.
    fn noted(&self, name: &str) -> Option<String> {
        let note = self.path.join(name);
        fs::symlink_metadata(&note).ok()?;
        Some(fs::read_to_string(note).unwrap_or_default())
    }

    fn brought(&self) -> Vec<String> {
        let noted = self.noted(BROUGHT).unwrap_or_default();
        noted.lines().map(String::from).collect()
    }

    /// Takes away each second name that `needs_none` says is not needed, and answers with the others.
    fn let_go(&self, mut needs_none: impl FnMut(&[u8], &Path) -> bool) -> Vec<KeptText> {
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
                    held_by: shown_path(&second),
                    is_note: false,
                });
            }
        }
        kept
    }

    /// Takes the folder away, unless a text or a note is in it.
    fn close(self) {
        let is_needed = |numbers: &Vec<_>| !numbers.is_empty();
        let has_note = [EDITS, BROUGHT].iter().any(|it| self.noted(it).is_some());
        if self.numbers().as_ref().map_or(true, is_needed) || has_note {
            return;
        }
        // Windows deletes no file that is open.
        drop(self.lock);
        let _ = fs::remove_file(self.path.join(UNNAMED));
        let _ = fs::remove_file(self.path.join(NAMES));
        let _ = fs::remove_dir(&self.path);
    }
}

/// Windows opens no folder to flush it, and keeps a rename without.
#[cfg_attr(
    windows,
    expect(clippy::unnecessary_wraps, reason = "Unix has an error")
)]
fn sync_folder(folder: &Path) -> IoResult<()> {
    #[cfg(unix)]
    File::open(folder)?.sync_all()?;
    #[cfg(not(unix))]
    let _ = folder;
    Ok(())
}

/// The folders that presses left beside `in_git`, those at work now among them.
fn folders_beside(in_git: &Path) -> impl Iterator<Item = PathBuf> {
    let entries = in_git.parent().and_then(|folder| fs::read_dir(folder).ok());
    let entries = entries.into_iter().flatten().flatten();
    let ours = entries.filter(|it| it.file_name().to_string_lossy().starts_with(PREFIX));
    ours.map(|it| it.path())
}

/// Takes away what presses that were cut off left beside `in_git`, where the file still stands with the
/// same text. The others stay, and are told.
fn clear_earlier(
    top: &Path,
    in_git: &Path,
    mut where_are: impl FnMut(&str) -> NotedEdits,
    is_left: impl Fn(&[String]) -> bool,
) -> Vec<KeptText> {
    let mut kept = Vec::new();
    for path in folders_beside(in_git) {
        if let Some(folder) = Folder::open(path) {
            let noted = folder.noted(EDITS);
            let brought = folder.noted(BROUGHT).map(|_| folder.brought());
            let has_nothing = folder.numbers().is_ok_and(|numbers| numbers.is_empty());
            // Whoever writes a note holds the lock.
            let is_cut = folder.path.join(UNNAMED).exists();
            let is_noted = noted.is_some() || brought.is_some();
            if !is_noted && has_nothing && folder.names.is_empty() && !is_cut {
                // One that is being made.
                continue;
            }
            let stands =
                |name: &[u8], second: &Path| has_one_text(second, &top.join(path_of(name)));
            kept.extend(folder.let_go(stands));
            let note = folder.path.join(EDITS);
            match noted.map(|commit| where_are(&commit)) {
                Some(NotedEdits::Found) => {
                    let _ = fs::remove_file(note);
                }
                Some(NotedEdits::Unknown) => kept.push(KeptText {
                    name: String::new(),
                    held_by: shown_path(&note),
                    is_note: true,
                }),
                Some(NotedEdits::InCommit) | None => {}
            }
            if !brought.is_some_and(|trees| is_left(&trees)) {
                let _ = fs::remove_file(folder.path.join(BROUGHT));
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

/// The way back of the files that Git took away or wrote over.
struct GivesBack<'a> {
    top: &'a Path,
    folder: &'a Folder,
    committed: Result<Committed<'a>, String>,
    /// The number of the next file that goes out of the way.
    next: usize,
    /// Each folder that had to be made.
    made: Vec<Vec<u8>>,
    /// What stood in the place of one, and is not Git's.
    saved: Vec<KeptText>,
}

impl GivesBack<'_> {
    /// Whether the file is at its place, or was put there. What another program wrote there keeps it.
    fn give_back(&mut self, name: &[u8], second: &Path) -> bool {
        let place = self.top.join(path_of(name));
        if has_one_text(second, &place) {
            return true;
        }
        // Git's file may also stand where one of its folders was.
        for above in folders_of(name) {
            if self.is_git_s(above) {
                let moved = self.out_of_the_way(above);
                self.judge(above, moved);
            }
        }
        let moved = self.is_git_s(name).then(|| self.out_of_the_way(name));
        for above in folders_of(name) {
            if fs::create_dir(self.top.join(path_of(above))).is_ok() {
                self.made.push(above.to_vec());
            }
        }
        // This takes no place that is taken.
        let is_back = fs::hard_link(second, &place).is_ok();
        if let Some(moved) = moved {
            if !is_back && let Some(moved) = &moved {
                // The place is as it was, unless it is somebody's by now.
                let _ = fs::hard_link(moved, &place);
            }
            self.judge(name, moved);
        }
        is_back
    }

    fn is_git_s(&self, name: &[u8]) -> bool {
        let is_git_s = self.committed.as_ref().is_ok_and(|it| it.has(name));
        is_git_s && is_file(&self.top.join(path_of(name)))
    }

    /// Moves what stands there into the folder, where it is compared: a program may save the file between
    /// the last look at it and any step that takes it away. The name goes first, for whoever comes after
    /// Atlas ended.
    fn out_of_the_way(&mut self, name: &[u8]) -> Option<PathBuf> {
        let mut names = self.folder.lock.as_ref()?;
        names.write_all(&[name, b"\0"].concat()).ok()?;
        let to = self.folder.second(self.next);
        self.next += 1;
        fs::rename(self.top.join(path_of(name)), &to).ok()?;
        Some(to)
    }

    /// Git's own text goes, and another's is told.
    fn judge(&mut self, name: &[u8], moved: Option<PathBuf>) {
        let Some(moved) = moved else { return };
        let looked_at = self.committed.as_ref().ok();
        let looked_at = looked_at.and_then(|it| it.stamps.get(name)?.as_ref());
        let is_the_one = looked_at.is_some() && stamp(&moved).as_ref() == looked_at;
        if !is_the_one || fs::remove_file(&moved).is_err() {
            self.saved.push(KeptText {
                name: readable(name),
                held_by: shown_path(&moved),
                is_note: false,
            });
        }
    }
}

/// What tells that a file was written since, or is another one.
type Stamp = (u64, SystemTime, (u64, u64));

fn stamp(path: &Path) -> Option<Stamp> {
    let stands = fs::symlink_metadata(path).ok()?;
    Some((stands.len(), stands.modified().ok()?, number_of(&stands)))
}

fn is_file(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|stands| !stands.is_dir())
}

/// Which files are as Git puts them back.
struct Committed<'a> {
    held: HeldFiles<'a>,
    /// Those that are not, with the ones Git was told not to look at.
    changed: Vec<Vec<u8>>,
    /// Of the files at the places of the names and of their folders, from before that was asked.
    stamps: BTreeMap<Vec<u8>, Option<Stamp>>,
}

impl<'a> Committed<'a> {
    fn read(top: &'a Path, names: &[Vec<u8>]) -> Result<Self, String> {
        let places = names
            .iter()
            .flat_map(|name| folders_of(name).chain([&**name]));
        let stamps = places.map(|name| (name.to_vec(), stamp(&top.join(path_of(name)))));
        let stamps = stamps.collect();
        let differ = ["diff", "--name-only", "-z", "--no-renames", "HEAD", "--"];
        let changed = [file_names(top, &differ)?, unseen_edits(top, ".")?].concat();
        let held = HeldFiles::of(top);
        Ok(Self {
            held,
            changed,
            stamps,
        })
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
    // The standard library tells no sign of it on Windows.
    if cfg!(unix) && number_of(&first) == number_of(&second) {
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

/// Which file it is, where that can be told.
#[cfg(unix)]
fn number_of(file: &fs::Metadata) -> (u64, u64) {
    use std::os::unix::fs::MetadataExt;
    (file.dev(), file.ino())
}

#[cfg(not(unix))]
fn number_of(_: &fs::Metadata) -> (u64, u64) {
    (0, 0)
}
