//! Git's own lock of an index, held by Atlas. While it is held no other Git stages, commits or goes to
//! another branch, so what is compared then stands until the index is written: a step that deletes what
//! is staged can run on a copy, and deletes nothing that was not compared.
//!
//! Such a step may be done while the index does not say so yet, and Atlas may end just then. So the copy
//! lies in a folder beside the index, and the lock says the name of that folder: [`end_left`] knows by
//! them which lock is Atlas's own, whether its step was done, and ends what is left of it.

use std::fs::{self, File, Permissions};
use std::io::{Error, ErrorKind, Result as IoResult, Write as _};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, Instant, SystemTime};

use act_door::Turn;
use hardened_git::GitOutput;

use crate::runner::{run_git, run_git_on_index, run_git_write_held};

#[cfg(test)]
mod tests;

const LOOK: Duration = Duration::from_millis(20);
const LONGEST_READ: Duration = Duration::from_secs(1);

const PREFIX: &str = "atlas-index-lock-";
/// Locked for as long as Atlas, or a Git it started for the step, is at work.
const OWNER: &str = "owner";
/// The very file that `index.lock` is, with the name of the folder in it. A folder without it is one that
/// is being made, or gone but for its name.
const LOCK: &str = "lock";
/// Stands while Atlas writes `index.lock` itself, where the disk gives no file a second name.
const WRITING: &str = "writing";
/// The commit that was checked out then.
const HEAD: &str = "head";
/// The index as it was locked.
const BEFORE: &str = "before";
/// The copy that becomes the index. It has this name only while it is whole.
const COPY: &str = "index";
const UNFINISHED: &str = "index.new";

/// Goes when it is dropped, and the index stays as it was.
pub struct IndexLock {
    index: PathBuf,
    folder: PathBuf,
    owner: File,
}

impl IndexLock {
    /// One without a copy yet. The error names `index.lock` where another Git has it, and only there.
    pub fn take(index: &Path) -> IoResult<Self> {
        if fs::symlink_metadata(lock_of(index)).is_ok() {
            return Err(of_another());
        }
        let (folder, owner) = folder_beside(index)?;
        let name = folder.file_name().unwrap_or_default().to_string_lossy();
        let held = Self {
            index: index.to_path_buf(),
            owner,
            folder: folder.clone(),
        };
        fs::write(folder.join(LOCK), name.as_bytes())?;
        lock(&folder, index)?;
        if let Some(head) = head(folder_of(index)) {
            fs::write(folder.join(HEAD), head)?;
        }
        fs::write(folder.join(BEFORE), fs::read(index)?)?;
        Ok(held)
    }

    /// With a copy of the index in it. Another Git that has the lock is waited for `longest`.
    pub fn with_copy(index: &Path, longest: Duration) -> IoResult<Self> {
        let begun = Instant::now();
        let lock = loop {
            match Self::take(index) {
                Err(error)
                    if error.kind() == ErrorKind::AlreadyExists && begun.elapsed() < longest =>
                {
                    std::thread::sleep(LOOK);
                }
                taken => break taken?,
            }
        };
        let stands = fs::metadata(index)?;
        lock.write(&fs::read(index)?, stands.modified()?, stands.permissions())?;
        Ok(lock)
    }

    /// Makes `bytes` the copy. Git compares the time an index was `written` with those of the files to
    /// tell which it has to read again.
    pub fn write(&self, bytes: &[u8], written: SystemTime, rights: Permissions) -> IoResult<()> {
        let unfinished = self.folder.join(UNFINISHED);
        let mut copy = File::create(&unfinished)?;
        copy.write_all(bytes)?;
        copy.set_modified(written)?;
        copy.set_permissions(rights)?;
        drop(copy);
        fs::rename(unfinished, self.file())
    }

    /// The copy, which a run of Git may take for its index.
    pub fn file(&self) -> PathBuf {
        self.folder.join(COPY)
    }

    /// Runs a Git that changes the copy, and the folder with it. Where Atlas ends meanwhile the lock counts
    /// as held until that Git ended too.
    pub fn change(&self, turn: &Turn, cwd: &Path, args: &[&str]) -> Result<GitOutput, String> {
        run_git_write_held(turn, cwd, args, &self.file(), &self.owner)
    }

    /// The copy is the index from here on, unless somebody took the lock away and staged or committed.
    pub fn becomes_index(self) -> IoResult<()> {
        install(folder_of(&self.index), &self.folder, &self.index)
    }
}

impl Drop for IndexLock {
    fn drop(&mut self) {
        clear(&self.folder, &self.index);
    }
}

fn lock_of(index: &Path) -> PathBuf {
    index.with_extension("lock")
}

fn folder_of(index: &Path) -> &Path {
    index.parent().unwrap_or(index)
}

fn of_another() -> Error {
    let kind = ErrorKind::AlreadyExists;
    Error::new(kind, format!("index.lock: {}", Error::from(kind)))
}

/// Makes `index.lock`, whole at once where the disk gives a file a second name. An exFAT disk and some
/// network shares give none.
fn lock(folder: &Path, index: &Path) -> IoResult<()> {
    match fs::hard_link(folder.join(LOCK), lock_of(index)) {
        Err(error) if error.kind() == ErrorKind::AlreadyExists => Err(of_another()),
        Err(_) => write_lock(folder, index),
        Ok(()) => Ok(()),
    }
}

fn write_lock(folder: &Path, index: &Path) -> IoResult<()> {
    let (named, lock) = (folder.join(LOCK), lock_of(index));
    let said = |error: Error| match error.kind() {
        ErrorKind::AlreadyExists => of_another(),
        kind => Error::new(kind, format!("no lock of the index: {error}")),
    };
    let writing = folder.join(WRITING);
    fs::write(&writing, "")?;
    let made = File::create_new(&lock);
    if made.is_err() {
        // First, so that nobody takes the empty lock of another Git for this one.
        let _ = fs::remove_file(&writing);
    }
    let mut made = made.map_err(said)?;
    if let Err(error) = fs::read(&named).and_then(|name| made.write_all(&name)) {
        drop(made);
        let _ = fs::remove_file(&lock);
        return Err(said(error));
    }
    fs::remove_file(writing)
}

/// `None` where Git does not say it. Nothing before the first commit.
fn head(at: &Path) -> Option<String> {
    let said = run_git(at, &["rev-parse", "--verify", "--quiet", "HEAD"]).ok()?;
    let is_said = said.success || said.stderr.trim().is_empty();
    is_said.then(|| said.stdout.trim().to_string())
}

fn is_head_as_noted(at: &Path, folder: &Path) -> bool {
    let noted = fs::read_to_string(folder.join(HEAD)).ok();
    noted.is_some() && head(at) == noted
}

/// A new folder, whose owner this is.
fn folder_beside(index: &Path) -> IoResult<(PathBuf, File)> {
    static MADE: AtomicU32 = AtomicU32::new(0);
    let folder = loop {
        let made = MADE.fetch_add(1, Ordering::Relaxed);
        let folder = index.with_file_name(format!("{PREFIX}{}-{made}", std::process::id()));
        match fs::create_dir(&folder) {
            Ok(()) => break folder,
            Err(error) if error.kind() == ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error),
        }
    };
    let made = File::create_new(folder.join(OWNER));
    // On a disk without locks nobody can say later that this run has ended, and the lock stays.
    let held = |owner: File| match owner.lock() {
        Err(error) if error.kind() != ErrorKind::Unsupported => Err(error),
        _ => Ok(owner),
    };
    match made.and_then(held) {
        Ok(owner) => Ok((folder, owner)),
        Err(error) => {
            clear(&folder, index);
            Err(error)
        }
    }
}

fn put_in_place(copy: &Path, index: &Path) -> IoResult<()> {
    // Windows flushes no file that was opened to be read.
    let written = File::options().read(true).write(cfg!(windows)).open(copy)?;
    written.sync_all()?;
    drop(written);
    let begun = Instant::now();
    while let Err(error) = fs::rename(copy, index) {
        // Windows also replaces none that another Git has open, which it has for a moment.
        let is_open = cfg!(windows) && error.kind() == ErrorKind::PermissionDenied;
        if !is_open || begun.elapsed() > LONGEST_READ {
            return Err(error);
        }
        std::thread::sleep(LOOK);
    }
    Ok(())
}

/// The copy as the index. Where somebody took the lock away by hand the step still counts, but over no
/// entry and no commit made since.
fn install(at: &Path, folder: &Path, index: &Path) -> IoResult<()> {
    if !is_own_lock(folder, index) {
        lock(folder, index)?;
        let is_as_it_was =
            is_head_as_noted(at, folder) && entries(at, index) == entries(at, &folder.join(BEFORE));
        if !is_as_it_was {
            return Err(Error::other("somebody took the lock away and staged"));
        }
    }
    put_in_place(&folder.join(COPY), index)
}

fn is_own_lock(folder: &Path, index: &Path) -> bool {
    let name = folder.file_name().unwrap_or_default().to_string_lossy();
    let lock = lock_of(index);
    fs::read(&lock).is_ok_and(|held| {
        held == name.as_bytes() || held.is_empty() && was_being_written(folder, &lock)
    })
}

/// Whether Atlas ended between making that empty lock and writing the name into it. Git's own is empty as
/// well, so the two files must be of one moment, which a FAT disk tells to two seconds.
fn was_being_written(folder: &Path, lock: &Path) -> bool {
    let of = |file: &Path| fs::metadata(file).and_then(|it| it.modified()).ok();
    let (Some(began), Some(made)) = (of(&folder.join(WRITING)), of(lock)) else {
        return false;
    };
    let between = made.duration_since(began);
    between.unwrap_or_else(|error| error.duration()) <= Duration::from_secs(2)
}

/// The copy first, so that whoever finds a folder cut off here finds nothing to end; then the lock, where
/// it is this folder's.
fn clear(folder: &Path, index: &Path) {
    // Git's own lock of the copy, which one that was killed leaves.
    let own = lock_of(&folder.join(COPY));
    for file in [&folder.join(COPY), &own, &folder.join(UNFINISHED)] {
        let _ = fs::remove_file(file);
    }
    if is_own_lock(folder, index) {
        let _ = fs::remove_file(lock_of(index));
    }
    for name in [BEFORE, HEAD, WRITING, LOCK, OWNER] {
        let _ = fs::remove_file(folder.join(name));
    }
    let _ = fs::remove_dir(folder);
}

/// Ends each step in the repository at `top` in the middle of which Atlas ended: where Git had done it,
/// its copy becomes the index, and else the index stays; the lock goes in both. A step that still has a
/// Git at work is left to it.
pub fn end_left(top: &Path, index: &Path) {
    let entries = index.parent().and_then(|folder| fs::read_dir(folder).ok());
    for entry in entries.into_iter().flatten().flatten() {
        if !entry.file_name().to_string_lossy().starts_with(PREFIX) {
            continue;
        }
        let folder = entry.path();
        if !is_as_made(&folder) {
            continue;
        }
        // Held to the end, so that two looks do not end one step together.
        let Some(_owner) = of_nobody(&folder.join(OWNER)) else {
            continue;
        };
        match end_one(top, &folder, index) {
            Ok(()) => clear(&folder, index),
            Err(error) => log::warn!("a step that was cut off stays locked: {error}"),
        }
    }
}

/// A repository copied whole can bring one along: a link is not followed, and no pipe is waited for.
fn is_as_made(folder: &Path) -> bool {
    let is_folder = fs::symlink_metadata(folder).is_ok_and(|it| it.is_dir());
    let names = [OWNER, LOCK, WRITING, HEAD, BEFORE, COPY];
    let mut files = names.map(|name| folder.join(name)).into_iter();
    // The owner is locked before there is a lock, so without one nobody can tell whether he is there.
    is_folder
        && folder.join(LOCK).exists()
        && files.all(|it| fs::symlink_metadata(it).map_or(true, |it| it.is_file()))
}

/// The file, where neither Atlas nor a Git it started has it any more.
fn of_nobody(owner: &Path) -> Option<File> {
    let mut options = File::options();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_SHARE_DELETE: u32 = 4;
        // There a lock is not its Git's as well, but an open file is told. Only who ends the step may
        // delete the file meanwhile.
        options.share_mode(FILE_SHARE_DELETE);
    }
    let owner = options.open(owner).ok()?;
    owner.try_lock().ok()?;
    Some(owner)
}

fn end_one(top: &Path, folder: &Path, index: &Path) -> Result<(), String> {
    let (before, copy) = (folder.join(BEFORE), folder.join(COPY));
    let (Ok(was), Ok(is)) = (fs::read(&before), fs::read(&copy)) else {
        return Ok(());
    };
    if was == is || entries(top, &copy).is_none() || !is_head_as_noted(top, folder) {
        return Ok(());
    }
    match install(top, folder, index) {
        // What somebody staged since stands.
        Err(error) if error.kind() == ErrorKind::Other => Ok(()),
        done => done.map_err(|error| error.to_string()),
    }
}

/// `None` where Git cannot read it.
fn entries(top: &Path, index: &Path) -> Option<Vec<u8>> {
    let list = ["ls-files", "--stage", "-v", "-z", "--full-name"];
    let read = run_git_on_index(top, &list, index, b"").ok()?;
    read.success().then_some(read.stdout)
}
