//! A Cargo profile folder (`target/debug`, `target/<platform>/release`) held for clearing, and the
//! only delete of build output there is.
//!
//! - **No build runs meanwhile.** A [`HeldProfile`] exists only while it holds every lock Cargo
//!   left in the folder. Cargo 1.95 leaves `.cargo-lock` alone and 1.100 two more; both wait for
//!   that one, so a folder an older Cargo filled is safe from a newer one too. A lock file is
//!   opened, never made and never deleted: with it gone, a build does not wait.
//! - **No link is followed.** The profile is opened once with every part of its path refused as a
//!   link, and everything below it is opened and removed by its name in a folder already open. A
//!   link found or planted below is removed as a link.
//! - **A clear cut off anywhere leaves a slower build, never a wrong one.** Cargo and rustc trust
//!   what is there as long as their note about it is, so the notes go first. Nothing is marked,
//!   moved or made, since all of that fails on a full disk.
//!
//! What the locks cannot say is the caller's to ask once they are held: whether a program from
//! inside the folder runs (Cargo has let go of them by then), and when it was last used.

use std::path::PathBuf;
use std::time::SystemTime;

use crate::os_error::IoFailure;

pub use platform::HeldProfile;

/// What a clear takes from the profile. Everything not named here stays.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ClearStep {
    /// `incremental`. The clear itself makes the folder look just used, so `last_used`, as it was
    /// before, becomes the folder's time again.
    Incremental { last_used: SystemTime },
    /// `incremental`, `.fingerprint`, `build` and `deps`.
    WholeProfile,
}

/// How a clear that took anything ended. One that could take nothing is a [`HeldProfileError`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ClearEnd {
    Done,
    /// The caller asked for it. The rest may be cleared later, or built upon.
    Stopped,
    /// Something could not be deleted, after other files were. What is left builds as after a stop.
    Partly,
}

#[derive(Debug, thiserror::Error)]
pub enum HeldProfileError {
    /// Cargo never built here, or the folder is a copy.
    #[error("the folder has no .cargo-lock")]
    NoLockFile,
    /// A build, or another clear.
    #[error("a build holds the folder")]
    HeldByBuild,
    #[error("a link or another kind of file stands at {}", .0.display())]
    Replaced(PathBuf),
    #[error("no space left on the disk")]
    StorageFull,
    #[error(transparent)]
    Io(IoFailure),
    /// Build output is cleared on macOS only.
    #[error("not offered on this system")]
    NotOffered,
}

#[cfg(target_os = "macos")]
mod platform {
    use std::cell::Cell;
    use std::ffi::OsStr;
    use std::fs::{File, TryLockError};
    use std::io;
    use std::os::fd::{AsFd, BorrowedFd, OwnedFd};
    use std::os::unix::ffi::OsStrExt;
    use std::path::{Path, PathBuf};

    use rustix::fs::{
        AtFlags, Dir, DirEntry, FileType, Mode, OFlags, fchmod, fstat, openat, unlinkat,
    };
    use rustix::io::Errno;

    use super::{ClearEnd, ClearStep, HeldProfileError};
    use crate::fault_points::{Operation, perform};
    use crate::os_error::IoFailure;
    use crate::source_disk::open_in_place;

    /// Cargo's own lock files; the first is in every profile it built in.
    const LOCKS: [&str; 3] = [".cargo-lock", ".cargo-build-lock", ".cargo-artifact-lock"];

    /// A folder of a profile, and the name of the notes inside it that go before all else in it.
    struct Part {
        folder: &'static str,
        notes: Option<&'static str>,
    }

    /// In the order they go. `.fingerprint` holds the notes about `build` and `deps` in the layout
    /// before Cargo 1.100; since then each piece in `build` has a `fingerprint` folder of its own.
    const PARTS: [Part; 4] = [
        Part {
            folder: "incremental",
            notes: Some("dep-graph.bin"),
        },
        Part {
            folder: ".fingerprint",
            notes: None,
        },
        Part {
            folder: "build",
            notes: Some("fingerprint"),
        },
        Part {
            folder: "deps",
            notes: None,
        },
    ];

    /// A profile folder with Cargo's locks held until this is dropped.
    #[derive(Debug)]
    pub struct HeldProfile {
        folder: File,
        path: PathBuf,
        _locks: Vec<File>,
    }

    impl HeldProfile {
        /// Holds `profile`, a real path as [`crate::real_path`] gives it, without waiting.
        pub fn hold(profile: &Path) -> Result<Self, HeldProfileError> {
            let folder = open_in_place(profile).map_err(|error| failure("open", profile, error))?;
            let mut locks = Vec::new();
            for name in LOCKS {
                let path = profile.join(name);
                let flags = OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC;
                let lock = match openat(&folder, name, flags, Mode::empty()) {
                    Err(Errno::NOENT) if locks.is_empty() => {
                        return Err(HeldProfileError::NoLockFile);
                    }
                    Err(Errno::NOENT) => continue,
                    opened => File::from(opened.map_err(|error| failure("open", &path, error))?),
                };
                lock.try_lock().map_err(|refused| match refused {
                    TryLockError::WouldBlock => HeldProfileError::HeldByBuild,
                    TryLockError::Error(error) => failure("flock", &path, error),
                })?;
                locks.push(lock);
            }
            Ok(Self {
                folder,
                path: profile.to_path_buf(),
                _locks: locks,
            })
        }

        /// Deletes what `step` names. `should_stop` is asked before each file and folder goes.
        pub fn clear(
            &self,
            step: ClearStep,
            should_stop: &dyn Fn() -> bool,
        ) -> Result<ClearEnd, HeldProfileError> {
            let parts = match step {
                ClearStep::Incremental { .. } => &PARTS[..1],
                ClearStep::WholeProfile => &PARTS[..],
            };
            let mut clearing = Clearing {
                should_stop,
                path: self.path.clone(),
                has_removed: Cell::new(false),
            };
            match clearing.remove_parts(self.folder.as_fd(), parts) {
                Err(Halt::Stopped) => return Ok(ClearEnd::Stopped),
                Err(Halt::Failed(_)) if clearing.has_removed.get() => return Ok(ClearEnd::Partly),
                Err(Halt::Failed(error)) => return Err(error),
                Ok(()) => {}
            }
            if let ClearStep::Incremental { last_used } = step {
                // Left looking just used, the folder only waits longer for its second step.
                let _ = self.folder.set_modified(last_used);
            }
            Ok(ClearEnd::Done)
        }
    }

    /// Why a clear ended before its end.
    enum Halt {
        Stopped,
        Failed(HeldProfileError),
    }

    struct Clearing<'a> {
        should_stop: &'a dyn Fn() -> bool,
        /// Of the entry at hand: for an error and for a test's fault points, never to reach a file.
        path: PathBuf,
        has_removed: Cell<bool>,
    }

    impl Clearing<'_> {
        fn remove_parts(&mut self, profile: BorrowedFd<'_>, parts: &[Part]) -> Result<(), Halt> {
            // All are opened before the first file goes, so one that is a link stops the whole
            // clear and not half of it.
            let mut opened = Vec::new();
            for part in parts {
                match open_folder(profile, part.folder) {
                    Err(Errno::NOENT) => {}
                    folder => {
                        let folder = folder.map_err(|error| {
                            Halt::Failed(failure("open", &self.path.join(part.folder), error))
                        })?;
                        opened.push((part, folder));
                    }
                }
            }
            for (part, folder) in opened {
                self.inside(OsStr::new(part.folder), |clearing| {
                    if let Some(notes) = part.notes {
                        clearing.remove_named(folder.as_fd(), notes)?;
                    }
                    clearing.empty(folder.as_fd())?;
                    clearing.unlink(profile, part.folder, AtFlags::REMOVEDIR)
                })?;
            }
            Ok(())
        }

        /// Removes everything called `name` at any depth below `folder`.
        fn remove_named(&mut self, folder: BorrowedFd<'_>, name: &str) -> Result<(), Halt> {
            for entry in self.entries(folder)? {
                if entry.file_name().to_bytes() == name.as_bytes() {
                    self.remove(folder, &entry)?;
                } else if let Some(child) = self.folder_at(folder, &entry)? {
                    self.inside(name_of(&entry), |clearing| {
                        clearing.remove_named(child.as_fd(), name)
                    })?;
                }
            }
            Ok(())
        }

        fn empty(&mut self, folder: BorrowedFd<'_>) -> Result<(), Halt> {
            for entry in self.entries(folder)? {
                self.remove(folder, &entry)?;
            }
            Ok(())
        }

        fn remove(&mut self, parent: BorrowedFd<'_>, entry: &DirEntry) -> Result<(), Halt> {
            let folder = self.folder_at(parent, entry)?;
            self.inside(name_of(entry), |clearing| {
                let flags = match folder {
                    Some(folder) => {
                        clearing.empty(folder.as_fd())?;
                        AtFlags::REMOVEDIR
                    }
                    None => AtFlags::empty(),
                };
                clearing.unlink(parent, entry.file_name(), flags)
            })
        }

        /// Removes `name` itself: `unlinkat` never follows a link there.
        fn unlink<P: rustix::path::Arg>(
            &self,
            parent: BorrowedFd<'_>,
            name: P,
            flags: AtFlags,
        ) -> Result<(), Halt> {
            if (self.should_stop)() {
                return Err(Halt::Stopped);
            }
            perform(Operation::Remove, &self.path, || {
                Ok(unlinkat(parent, name, flags)?)
            })
            .map_err(|error| Halt::Failed(failure("unlink", &self.path, error)))?;
            self.has_removed.set(true);
            Ok(())
        }

        /// The folder `entry` names, `None` for anything else, also for a link put there since the
        /// listing.
        fn folder_at(
            &self,
            parent: BorrowedFd<'_>,
            entry: &DirEntry,
        ) -> Result<Option<OwnedFd>, Halt> {
            if !matches!(entry.file_type(), FileType::Directory | FileType::Unknown) {
                return Ok(None);
            }
            match open_folder(parent, entry.file_name()) {
                Err(Errno::LOOP | Errno::NOTDIR) => Ok(None),
                opened => opened.map(Some).map_err(|error| {
                    Halt::Failed(failure("open", &self.path.join(name_of(entry)), error))
                }),
            }
        }

        /// The whole listing before the first delete: macOS may skip entries of a folder that
        /// shrinks while it is read.
        fn entries(&self, folder: BorrowedFd<'_>) -> Result<Vec<DirEntry>, Halt> {
            let_its_owner_write(folder);
            Dir::read_from(folder)
                .and_then(|listing| {
                    listing
                        .filter(|entry| {
                            !entry.as_ref().is_ok_and(|entry| {
                                matches!(entry.file_name().to_bytes(), b"." | b"..")
                            })
                        })
                        .collect()
                })
                .map_err(|error| Halt::Failed(failure("readdir", &self.path, error)))
        }

        fn inside<T>(&mut self, name: &OsStr, act: impl FnOnce(&mut Self) -> T) -> T {
            self.path.push(name);
            let answer = act(self);
            self.path.pop();
            answer
        }
    }

    /// A build script may leave a folder read-only, and nothing in such a one can be deleted. It goes as
    /// a whole, and the next build makes it again. Where this fails, the delete says so.
    fn let_its_owner_write(folder: BorrowedFd<'_>) {
        if let Ok(found) = fstat(folder) {
            let mode = Mode::from_raw_mode(found.st_mode);
            if !mode.contains(Mode::WUSR | Mode::XUSR) {
                let _ = fchmod(folder, mode | Mode::RWXU);
            }
        }
    }

    fn name_of(entry: &DirEntry) -> &OsStr {
        OsStr::from_bytes(entry.file_name().to_bytes())
    }

    fn open_folder<P: rustix::path::Arg>(
        parent: BorrowedFd<'_>,
        name: P,
    ) -> rustix::io::Result<OwnedFd> {
        let flags = OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC;
        openat(parent, name, flags, Mode::empty())
    }

    fn failure(
        syscall: &'static str,
        path: &Path,
        error: impl Into<io::Error>,
    ) -> HeldProfileError {
        let error = error.into();
        if error.kind() == io::ErrorKind::StorageFull {
            return HeldProfileError::StorageFull;
        }
        match Errno::from_io_error(&error) {
            Some(Errno::LOOP | Errno::NOTDIR) => HeldProfileError::Replaced(path.to_path_buf()),
            _ => HeldProfileError::Io(IoFailure::new(syscall, path, error)),
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        /// No test fills a disk; what the system answers then is a case of its own, not a text.
        #[test]
        fn a_full_disk_is_told_apart_from_another_failure() {
            let told = |errno| failure("unlink", Path::new("deps"), errno);
            assert!(matches!(told(Errno::NOSPC), HeldProfileError::StorageFull));
            assert!(matches!(told(Errno::ACCESS), HeldProfileError::Io(_)));
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod platform {
    use std::convert::Infallible;
    use std::path::Path;

    use super::{ClearEnd, ClearStep, HeldProfileError};

    /// Never made on this system.
    #[derive(Debug)]
    pub struct HeldProfile(Infallible);

    impl HeldProfile {
        pub fn hold(_profile: &Path) -> Result<Self, HeldProfileError> {
            Err(HeldProfileError::NotOffered)
        }

        pub fn clear(
            &self,
            _step: ClearStep,
            _should_stop: &dyn Fn() -> bool,
        ) -> Result<ClearEnd, HeldProfileError> {
            match self.0 {}
        }
    }
}
