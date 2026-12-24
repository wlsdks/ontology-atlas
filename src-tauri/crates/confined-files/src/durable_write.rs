//! The one way to write a whole file so a crash or a power loss leaves the old contents or the new,
//! never a truncated file: a private temporary beside it, filled, flushed to disk, renamed over the
//! file, then the folder flushed so the rename itself survives a power loss.
//!
//! The folder flush runs after the rename has already published the new contents, so its failure
//! cannot undo the write and is not reported as one: it comes back as [`FolderFlush::Failed`] for
//! the caller to log. Use this for any file the app keeps for itself (a record of granted folders, a
//! journal, a store); a vault write that must also check the file it replaces goes through
//! [`crate::write_atomically`].

use std::fs::{File, OpenOptions};
use std::io;
use std::path::{Path, PathBuf};

use crate::fault_points::{Operation, flush, perform, write_whole};
use crate::literal_path::literal_path;
use crate::temporary_name::next_atomic_temporary_name;

/// How the flush of the folder after the rename went. The file is written in every case.
#[must_use = "a failed folder flush is worth a log line"]
#[derive(Debug)]
pub enum FolderFlush {
    /// The folder entry is on disk.
    Done,
    /// The platform offers no folder flush (Windows), and its rename is already durable.
    NotOffered,
    /// The file is written, but the rename may not survive a power loss.
    Failed(io::Error),
}

/// Writes `bytes` as the whole of `path` (see the module documentation).
pub fn write_file_durably(path: &Path, bytes: &[u8]) -> io::Result<FolderFlush> {
    write_file_durably_with(path, |file| write_whole(file, bytes, path), || Ok(()))
}

/// [`write_file_durably`] where `write_contents` writes the contents into the temporary and `before_rename`
/// runs after the contents are on disk and right before the rename; an error from either leaves
/// `path` untouched and removes the temporary.
pub fn write_file_durably_with(
    path: &Path,
    write_contents: impl FnOnce(&mut File) -> io::Result<()>,
    before_rename: impl FnOnce() -> io::Result<()>,
) -> io::Result<FolderFlush> {
    let file_name = path
        .file_name()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "the path names no file"))?
        .to_string_lossy();
    let folder = path
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "the path has no folder"))?;
    let (temporary, mut file) = create_temporary(folder, &file_name)?;
    let written = (|| {
        write_contents(&mut file)?;
        // Before the rename, or a power loss can leave the new name with the contents still in
        // the cache.
        flush(&temporary, || file.sync_all())?;
        drop(file);
        before_rename()?;
        perform(Operation::Rename, path, || {
            std::fs::rename(literal_path(&temporary), literal_path(path))
        })
    })();
    if let Err(error) = written {
        // Only the temporary; the file itself was never touched.
        let _ = perform(Operation::Remove, &temporary, || {
            std::fs::remove_file(literal_path(&temporary))
        });
        return Err(error);
    }
    Ok(flush_folder(folder))
}

fn create_temporary(folder: &Path, file_name: &str) -> io::Result<(PathBuf, File)> {
    let mut last = None;
    for _ in 0..64 {
        let candidate = folder.join(next_atomic_temporary_name(file_name));
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        // Owner-only: these are the app's own files, and one of them mirrors a credential.
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        match perform(Operation::Create, &candidate, || {
            options.open(literal_path(&candidate))
        }) {
            Ok(file) => return Ok((candidate, file)),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => last = Some(error),
            Err(error) => return Err(error),
        }
    }
    Err(last.unwrap_or_else(|| io::Error::from(io::ErrorKind::AlreadyExists)))
}

#[cfg(unix)]
pub(crate) fn flush_folder(folder: &Path) -> FolderFlush {
    match File::open(folder).and_then(|handle| flush(folder, || handle.sync_all())) {
        Ok(()) => FolderFlush::Done,
        Err(error) => FolderFlush::Failed(error),
    }
}

#[cfg(not(unix))]
pub(crate) fn flush_folder(_folder: &Path) -> FolderFlush {
    FolderFlush::NotOffered
}

#[cfg(test)]
mod tests {
    use std::io::Write;

    use super::*;

    fn names_in(folder: &Path) -> Vec<String> {
        let mut names: Vec<String> = std::fs::read_dir(folder)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn replaces_the_whole_file_and_leaves_no_temporary() {
        let folder = tempfile::tempdir().unwrap();
        let target = folder.path().join("grants.json");
        std::fs::write(&target, "old and longer than the new text").unwrap();
        let flush = write_file_durably(&target, b"new").unwrap();
        assert!(!matches!(flush, FolderFlush::Failed(_)), "{flush:?}");
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "new");
        assert_eq!(names_in(folder.path()), ["grants.json"]);
    }

    #[test]
    fn a_refusal_before_the_rename_leaves_the_file_and_no_temporary() {
        let folder = tempfile::tempdir().unwrap();
        let target = folder.path().join("store.json");
        std::fs::write(&target, "old").unwrap();
        let refused = write_file_durably_with(
            &target,
            |file| file.write_all(b"new"),
            || Err(io::Error::other("changed")),
        )
        .unwrap_err();
        assert_eq!(refused.to_string(), "changed");
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "old");
        assert_eq!(names_in(folder.path()), ["store.json"]);
    }

    #[test]
    fn a_file_name_near_the_limit_is_written() {
        let folder = tempfile::tempdir().unwrap();
        let target = folder.path().join(format!("{}.json", "n".repeat(245)));
        let flush = write_file_durably(&target, b"{}").unwrap();
        assert!(!matches!(flush, FolderFlush::Failed(_)), "{flush:?}");
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "{}");
    }
}
