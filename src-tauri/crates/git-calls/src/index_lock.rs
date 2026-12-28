//! Git's own lock of an index, held by Atlas. While it is held no other Git stages, commits or goes to
//! another branch, so what is compared then stands until the index is written: a step that deletes what
//! is staged can run on the locked copy, and deletes nothing that was not compared.

use std::fs::{self, File};
use std::io::{Error, ErrorKind, Result as IoResult, Write as _};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

const LOOK: Duration = Duration::from_millis(20);
const LONGEST_READ: Duration = Duration::from_secs(1);

/// Goes when it is dropped, and the index stays as it was.
pub struct IndexLock {
    index: PathBuf,
    file: PathBuf,
    is_held: bool,
}

impl IndexLock {
    /// An empty one. The error names `index.lock` where another Git has it.
    pub fn take(index: &Path) -> IoResult<Self> {
        let file = index.with_extension("lock");
        let taken = File::options().write(true).create_new(true).open(&file);
        taken.map_err(|error| Error::new(error.kind(), format!("index.lock: {error}")))?;
        Ok(Self {
            index: index.to_path_buf(),
            file,
            is_held: true,
        })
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
        let mut copy = File::options().write(true).open(&lock.file)?;
        copy.write_all(&fs::read(index)?)?;
        // Git compares it with the times of the files to tell which it has to read again.
        copy.set_modified(stands.modified()?)?;
        copy.set_permissions(stands.permissions())?;
        Ok(lock)
    }

    /// The locked file, which a run of Git may take for its index.
    pub fn file(&self) -> &Path {
        &self.file
    }

    /// What is in the locked file is the index from here on.
    pub fn becomes_index(mut self) -> IoResult<()> {
        // Windows flushes no file that was opened to be read.
        let written = File::options()
            .read(true)
            .write(cfg!(windows))
            .open(&self.file)?;
        written.sync_all()?;
        drop(written);
        let begun = Instant::now();
        while let Err(error) = fs::rename(&self.file, &self.index) {
            // Windows also replaces none that another Git has open, which it has for a moment.
            let is_open = cfg!(windows) && error.kind() == ErrorKind::PermissionDenied;
            if !is_open || begun.elapsed() > LONGEST_READ {
                return Err(error);
            }
            std::thread::sleep(LOOK);
        }
        // Whatever stands under the name from now on is another Git's.
        self.is_held = false;
        Ok(())
    }
}

impl Drop for IndexLock {
    fn drop(&mut self) {
        if self.is_held {
            // The first is the lock of a Git that ran on the copy and was ended there.
            let _ = fs::remove_file(self.file.with_extension("lock.lock"));
            let _ = fs::remove_file(&self.file);
        }
    }
}
