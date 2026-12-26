//! The folder the sockets lie in. It stands while a door is open, and what a crash left is known by a
//! file that nobody holds any more.

use std::fs::{self, File, OpenOptions, Permissions};
use std::io;
use std::os::unix::fs::{OpenOptionsExt as _, PermissionsExt as _};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, PoisonError, Weak};

use tempfile::TempDir;

const PREFIX: &str = "atlas-door-";
const HELD_FILE: &str = "held";

#[derive(Debug)]
pub(crate) struct Folder {
    path: TempDir,
    /// Locked while this Atlas runs.
    _held: File,
    opened: AtomicU64,
}

impl Folder {
    fn new() -> io::Result<Self> {
        let path = tempfile::Builder::new()
            .prefix(PREFIX)
            .permissions(Permissions::from_mode(0o700))
            .tempdir()?;
        let held = OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(path.path().join(HELD_FILE))?;
        held.try_lock()?;
        Ok(Self {
            path,
            _held: held,
            opened: AtomicU64::new(0),
        })
    }

    pub(crate) fn next_socket(&self) -> PathBuf {
        let number = self.opened.fetch_add(1, Ordering::Relaxed);
        self.path.path().join(format!("{number}.sock"))
    }
}

/// The one folder of this Atlas, which goes with its last door.
#[derive(Clone, Debug, Default)]
pub(crate) struct Folders(Arc<Mutex<Weak<Folder>>>);

impl Folders {
    pub(crate) fn folder(&self) -> io::Result<Arc<Folder>> {
        let mut standing = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(folder) = standing.upgrade() {
            return Ok(folder);
        }
        let folder = Arc::new(Folder::new()?);
        *standing = Arc::downgrade(&folder);
        drop(standing);
        Ok(folder)
    }

    /// Removes each folder of an Atlas that is gone. One without the file stays: it may have just begun.
    pub(crate) fn clear_left(temporary: &Path) {
        let entries = fs::read_dir(temporary).into_iter().flatten().flatten();
        let ours = entries.filter(|entry| {
            let name = entry.file_name();
            // The entry itself, so no link is followed.
            name.as_encoded_bytes().starts_with(PREFIX.as_bytes())
                && entry.file_type().is_ok_and(|kind| kind.is_dir())
        });
        for folder in ours {
            let is_left =
                File::open(folder.path().join(HELD_FILE)).is_ok_and(|held| held.try_lock().is_ok());
            if is_left {
                let _ = fs::remove_dir_all(folder.path());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_is_for_this_account_alone_and_goes_with_its_last_door() {
        let folders = Folders::default();
        let folder = folders.folder().unwrap();
        let path = folder.path.path().to_path_buf();
        let mode = fs::metadata(&path).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o700);

        let second = folders.folder().unwrap();
        assert!(Arc::ptr_eq(&folder, &second));
        assert_ne!(folder.next_socket(), second.next_socket());
        drop(folder);
        assert!(path.exists());
        drop(second);
        assert!(!path.exists());
        assert_ne!(folders.folder().unwrap().path.path(), path);
    }

    #[test]
    fn only_what_a_crash_left_is_swept() {
        let temporary = tempfile::tempdir().unwrap();
        let folder = |name: &str| {
            let folder = temporary.path().join(name);
            fs::create_dir(&folder).unwrap();
            folder
        };
        let left = folder("atlas-door-left");
        fs::write(left.join(HELD_FILE), "").unwrap();
        fs::write(left.join("0.sock"), "").unwrap();
        let running = folder("atlas-door-running");
        let held = File::create(running.join(HELD_FILE)).unwrap();
        held.try_lock().unwrap();
        let begun = folder("atlas-door-begun");
        let others = folder("others");
        fs::write(others.join(HELD_FILE), "").unwrap();
        let a_link = temporary.path().join("atlas-door-link");
        std::os::unix::fs::symlink(&others, &a_link).unwrap();

        Folders::clear_left(temporary.path());

        assert!(!left.exists());
        assert!(
            [running, begun, others, a_link]
                .iter()
                .all(|path| path.exists())
        );
    }
}
