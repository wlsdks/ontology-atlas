//! A log only one Atlas writes: whole lines added at its end, under a lock held until it is dropped.

use std::fs::{File, TryLockError};
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use crate::durable_write::{flush_folder, write_file_durably};
use crate::fault_points::{Operation, flush, perform, perform_read, write_whole};
use crate::literal_path::literal_path;
use crate::plain_file::{create_append, open_append};

mod in_turn;
#[cfg(test)]
mod tests;

pub use in_turn::{InTurn, lock_in_turn};

/// Whether an append returns before its line is on the disk itself.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Durable {
    Yes,
    /// The system has it: only a power cut loses it.
    No,
}

#[derive(Debug, thiserror::Error)]
pub enum OwnLogRefused {
    #[error("another program holds the log's lock")]
    HeldByAnother,
    #[error("the log's lock file cannot be locked")]
    NoLock(#[source] io::Error),
    #[error("the log cannot be opened")]
    Unusable(#[from] io::Error),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum LastLine {
    Whole,
    Torn,
}

#[derive(Debug)]
pub struct OwnLog {
    path: PathBuf,
    file: File,
    last_line: LastLine,
    _locked_until_dropped: Locked,
}

/// A program started while the lock is held shares the open file until it runs its own code, so closing
/// ours alone would leave the lock with it: unlocking takes it from both.
#[derive(Debug)]
struct Locked(File);

impl Drop for Locked {
    fn drop(&mut self) {
        // A failed unlock leaves what closing leaves: the lock goes with the last copy.
        let _ = self.0.unlock();
    }
}

impl OwnLog {
    /// Locks the log at `path` for this program by the file at `lock_path`, and shows `trim` what the
    /// log holds. What `trim` returns replaces that; a log that cannot be replaced stays as it is, for
    /// the next start to trim.
    pub fn lock_and_open(
        path: &Path,
        lock_path: &Path,
        trim: impl FnOnce(&[u8]) -> Option<Vec<u8>>,
    ) -> Result<Self, OwnLogRefused> {
        let folder = path
            .parent()
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "the path has no folder"))?;
        perform(Operation::MakeFolder, folder, || {
            std::fs::create_dir_all(literal_path(folder))
        })?;
        let locked = lock(lock_path)?;
        let mut held = Vec::new();
        let mut file = open_or_create(path)?;
        perform_read(path, || file.read_to_end(&mut held))?;
        if let Some(kept) = trim(&held) {
            // Windows replaces no file that is open.
            drop(file);
            if write_file_durably(path, &kept).is_ok() {
                held = kept;
            }
            file = open_or_create(path)?;
        }
        let last_line = match held.last() {
            None | Some(b'\n') => LastLine::Whole,
            Some(_) => LastLine::Torn,
        };
        Ok(Self {
            path: path.to_path_buf(),
            file,
            last_line,
            _locked_until_dropped: locked,
        })
    }

    /// All the log holds now.
    pub fn read(&mut self) -> io::Result<Vec<u8>> {
        let mut held = Vec::new();
        self.file.seek(SeekFrom::Start(0))?;
        perform_read(&self.path, || self.file.read_to_end(&mut held))?;
        Ok(held)
    }

    /// Adds `line`, given without its line feed, in one write. An error leaves it unknown whether the
    /// line is there; the next one starts on a line of its own in either case.
    pub fn append(&mut self, line: &[u8], durable: Durable) -> io::Result<()> {
        if line.contains(&b'\n') {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "a line of a log holds no line feed",
            ));
        }
        let mut bytes = Vec::with_capacity(line.len() + 2);
        if self.last_line == LastLine::Torn {
            bytes.push(b'\n');
        }
        bytes.extend_from_slice(line);
        bytes.push(b'\n');
        self.last_line = LastLine::Torn;
        write_whole(&mut self.file, &bytes, &self.path)?;
        self.last_line = LastLine::Whole;
        match durable {
            Durable::Yes => flush(&self.path, || self.file.sync_all()),
            Durable::No => Ok(()),
        }
    }
}

/// Of a file nothing replaces. A trim replaces the log itself, so two programs could each lock one.
fn lock(path: &Path) -> Result<Locked, OwnLogRefused> {
    let file = open_or_create(path)?;
    let asked = perform(Operation::Lock, path, || match file.try_lock() {
        Err(TryLockError::Error(error)) => Err(error),
        answered => Ok(answered),
    });
    match asked {
        Ok(Ok(())) => Ok(Locked(file)),
        Ok(Err(_)) => Err(OwnLogRefused::HeldByAnother),
        Err(error) => Err(OwnLogRefused::NoLock(error)),
    }
}

/// Readable by the person only, and never through a link.
fn open_or_create(path: &Path) -> io::Result<File> {
    match open_append(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
        opened => return opened,
    }
    match perform(Operation::Create, path, || create_append(path)) {
        // Another program made it since.
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => open_append(path),
        Err(error) => Err(error),
        Ok(file) => {
            // Some disks flush no folder, and refusing every one of them would keep the log from
            // ever being written there.
            if let Some(folder) = path.parent() {
                let _ = flush_folder(folder);
            }
            Ok(file)
        }
    }
}
