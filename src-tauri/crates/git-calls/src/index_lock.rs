//! Git's own lock of an index, held by Atlas. While it is held no other Git stages, commits or goes to
//! another branch, so what is compared then stands until the index is written: a step that deletes what
//! is staged can run on a copy, and deletes nothing that was not compared.
//!
//! Such a step may be done while the index does not say so yet, and Atlas may end just then. So the copy
//! lies in a folder beside the index, and the lock is a second name of a file in it: [`end_left`] knows
//! by them which lock is Atlas's own, whether its step was done, and ends what is left of it.

use std::fs::{self, File, Permissions};
use std::io::{Error, ErrorKind, Result as IoResult, Write as _};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, Instant, SystemTime};

use act_door::Turn;
use hardened_git::GitOutput;

use crate::runner::{run_git_on_index, run_git_write_held};

#[cfg(test)]
mod tests;

const LOOK: Duration = Duration::from_millis(20);
const LONGEST_READ: Duration = Duration::from_secs(1);

const PREFIX: &str = "atlas-index-lock-";
/// Locked for as long as Atlas, or a Git it started for the step, is at work.
const OWNER: &str = "owner";
/// The very file that `index.lock` is, with the name of the folder in it.
const LOCK: &str = "lock";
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
    /// One without a copy yet. The error names `index.lock` where another Git has it.
    pub fn take(index: &Path) -> IoResult<Self> {
        let taken = |error: Error| Error::new(error.kind(), format!("index.lock: {error}"));
        let lock = lock_of(index);
        if fs::symlink_metadata(&lock).is_ok() {
            return Err(taken(ErrorKind::AlreadyExists.into()));
        }
        let (folder, owner) = folder_beside(index)?;
        let name = folder.file_name().unwrap_or_default().to_string_lossy();
        let held = Self {
            index: index.to_path_buf(),
            owner,
            folder: folder.clone(),
        };
        fs::write(folder.join(LOCK), name.as_bytes())?;
        fs::hard_link(folder.join(LOCK), lock).map_err(taken)?;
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

    /// The copy is the index from here on.
    pub fn becomes_index(self) -> IoResult<()> {
        put_in_place(&self.file(), &self.index)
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
    match made.and_then(|owner| owner.lock().map(|()| owner)) {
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

fn is_own_lock(folder: &Path, index: &Path) -> bool {
    let name = folder.file_name().unwrap_or_default().to_string_lossy();
    fs::read(lock_of(index)).is_ok_and(|held| held == name.as_bytes())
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
    for name in [BEFORE, LOCK, OWNER] {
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
    let mut files = [OWNER, LOCK, BEFORE, COPY]
        .map(|name| folder.join(name))
        .into_iter();
    is_folder && files.all(|it| fs::symlink_metadata(it).map_or(true, |it| it.is_file()))
}

/// The file, where neither Atlas nor a Git it started has it any more.
fn of_nobody(owner: &Path) -> Option<File> {
    let mut options = File::options();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        // There a lock is not its Git's as well, but an open file is told.
        options.share_mode(0);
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
    if was == is || entries(top, &copy).is_none() {
        return Ok(());
    }
    if !is_own_lock(folder, index) {
        // Somebody took the lock away by hand. The step still counts where nothing was staged since.
        fs::hard_link(folder.join(LOCK), lock_of(index)).map_err(|error| error.to_string())?;
        if entries(top, index) != entries(top, &before) {
            return Ok(());
        }
    }
    put_in_place(&copy, index).map_err(|error| error.to_string())
}

/// `None` where Git cannot read it.
fn entries(top: &Path, index: &Path) -> Option<Vec<u8>> {
    let list = ["ls-files", "--stage", "-v", "-z", "--full-name"];
    let read = run_git_on_index(top, &list, index, b"").ok()?;
    read.success().then_some(read.stdout)
}
