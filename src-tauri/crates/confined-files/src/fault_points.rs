//! Every operation that changes a file, named and counted, so a test can make a write stop, fail or
//! race another program at any one of them.
//!
//! A writer runs each of its operations through [`perform`]. The released program counts nothing:
//! without `test-hooks`, [`perform`] only runs the operation. With it a test watches a folder
//! ([`FaultRun::under`]), or starts a program with `ATLAS_TEST_FAULT` (`<fault>:<number>:<folder>`),
//! and the operation with that number below the folder meets the fault. A test asks for number
//! 0, 1, 2 and on until none is reached, which is every point between two operations and not a
//! chosen few.

use std::fs::File;
use std::io::{self, Write};
use std::path::Path;

/// What one operation does to the disk.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Operation {
    MakeFolder,
    Create,
    SetMode,
    Write,
    Flush,
    Rename,
    Remove,
    Lock,
    /// The files are written and the answer is not sent yet.
    Answer,
}

/// Runs `act`, unless a test has planted a fault at this operation.
#[cfg(not(feature = "test-hooks"))]
#[inline]
pub fn perform<T>(
    _operation: Operation,
    _path: &Path,
    act: impl FnOnce() -> io::Result<T>,
) -> io::Result<T> {
    act()
}

/// Runs `act`, which reads `path`, unless a test keeps that file from being read
/// ([`FaultRun::unreadable`]). A read changes nothing, so it is counted by no other fault.
#[cfg(not(feature = "test-hooks"))]
#[inline]
pub fn perform_read<T>(_path: &Path, act: impl FnOnce() -> io::Result<T>) -> io::Result<T> {
    act()
}

/// Writes all of `bytes`, as two operations in a test build: a full disk or a crash leaves the first
/// half of a write as easily as none of it.
pub fn write_whole(file: &mut File, bytes: &[u8], path: &Path) -> io::Result<()> {
    #[cfg(feature = "test-hooks")]
    let (first, rest) = bytes.split_at(bytes.len() / 2);
    #[cfg(feature = "test-hooks")]
    perform(Operation::Write, path, || file.write_all(first))?;
    #[cfg(not(feature = "test-hooks"))]
    let rest = bytes;
    perform(Operation::Write, path, || file.write_all(rest))
}

/// Runs the flush `act`, counted as one operation. A watched flush is not sent to the disk: a
/// planted death keeps what was written, and the flushes of a thousand runs would be most of their
/// time.
pub fn flush(path: &Path, act: impl FnOnce() -> io::Result<()>) -> io::Result<()> {
    #[cfg(feature = "test-hooks")]
    if FaultRun::watches(path) {
        return perform(Operation::Flush, path, || Ok(()));
    }
    perform(Operation::Flush, path, act)
}

#[cfg(feature = "test-hooks")]
pub use planted::{Fault, FaultRun, perform, perform_read};

#[cfg(feature = "test-hooks")]
mod planted {
    use std::io;
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::{Mutex, MutexGuard, Once, PoisonError};

    use super::Operation;

    const VARIABLE: &str = "ATLAS_TEST_FAULT";
    /// The status a program ends with when its planted death comes.
    const DIED: i32 = 9;

    /// What happens at the operation a test chose.
    pub enum Fault {
        /// The process dies: this operation and every later one, cleaning up included, never
        /// happens.
        Dies,
        /// This operation fails and every later one works.
        Fails,
        /// The disk is full from here on: every operation that takes space fails.
        DiskFull,
        /// Every read fails with this and every change works, as while another program holds the file.
        Unreadable(io::ErrorKind),
        /// Another program runs just before this operation.
        Meanwhile(Box<dyn FnOnce() + Send>),
    }

    impl Operation {
        fn takes_space(self) -> bool {
            matches!(self, Self::MakeFolder | Self::Create | Self::Write)
        }
    }

    struct Watched {
        id: u64,
        folder: PathBuf,
        at: usize,
        fault: Option<Fault>,
        seen: usize,
        reached: Option<(Operation, PathBuf)>,
        is_whole_process: bool,
    }

    static RUNS: Mutex<Vec<Watched>> = Mutex::new(Vec::new());

    fn runs() -> MutexGuard<'static, Vec<Watched>> {
        static READ_VARIABLE: Once = Once::new();
        READ_VARIABLE.call_once(|| {
            if let Some(watched) = asked_by_variable() {
                lock().push(watched);
            }
        });
        lock()
    }

    fn lock() -> MutexGuard<'static, Vec<Watched>> {
        RUNS.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn asked_by_variable() -> Option<Watched> {
        let asked = std::env::var(VARIABLE).ok()?;
        let mut parts = asked.splitn(3, ':');
        let fault = match parts.next()? {
            "dies" => Fault::Dies,
            "fails" => Fault::Fails,
            "disk-full" => Fault::DiskFull,
            _ => return None,
        };
        Some(Watched {
            id: 0,
            at: parts.next()?.parse().ok()?,
            folder: plain(Path::new(parts.next()?)),
            fault: Some(fault),
            seen: 0,
            reached: None,
            is_whole_process: true,
        })
    }

    /// Plants one fault below one folder until it is dropped. Runs of other folders do not meet it,
    /// so tests with a folder of their own run side by side.
    pub struct FaultRun(u64);

    impl FaultRun {
        /// `fault` at the operation numbered `at` (from 0) among those below `folder`.
        pub fn under(folder: &Path, at: usize, fault: Fault) -> Self {
            static NEXT: AtomicU64 = AtomicU64::new(1);
            let id = NEXT.fetch_add(1, Ordering::Relaxed);
            runs().push(Watched {
                id,
                folder: plain(folder),
                at,
                fault: Some(fault),
                seen: 0,
                reached: None,
                is_whole_process: false,
            });
            Self(id)
        }

        /// The operation the fault met and its file, `None` while fewer operations ran: the
        /// enumeration is over.
        pub fn reached(&self) -> Option<(Operation, PathBuf)> {
            runs()
                .iter()
                .find(|run| run.id == self.0)
                .and_then(|run| run.reached.clone())
        }

        /// Every read of `path`, or of a file below it, fails until this is dropped. Asked of the
        /// reader and not of the disk, so it holds for root and on Windows, where a mode does not.
        pub fn unreadable(path: &Path) -> Self {
            Self::unreadable_with(path, io::ErrorKind::PermissionDenied)
        }

        /// The same, where the reads fail with `error`.
        pub fn unreadable_with(path: &Path, error: io::ErrorKind) -> Self {
            Self::under(path, 0, Fault::Unreadable(error))
        }

        /// Counts below `folder` and never meets a fault, so a test's own setup flushes nothing to the
        /// disk. A fault planted later over the same folder is met instead.
        pub fn unharmed(folder: &Path) -> Self {
            Self::under(folder, usize::MAX, Fault::Fails)
        }

        /// Whether a fault is planted over `path`, for work that must then keep one order.
        pub fn watches(path: &Path) -> bool {
            let path = plain(path);
            runs().iter().any(|run| {
                !matches!(run.fault, Some(Fault::Unreadable(_))) && path.starts_with(&run.folder)
            })
        }
    }

    impl Drop for FaultRun {
        fn drop(&mut self) {
            runs().retain(|run| run.id != self.0);
        }
    }

    /// One spelling of a path, where Windows has a second one for a name looked up as it is.
    fn plain(path: &Path) -> PathBuf {
        dunce::simplified(path).to_path_buf()
    }

    fn refused(text: &str) -> io::Error {
        io::Error::other(text.to_string())
    }

    pub fn perform_read<T>(path: &Path, act: impl FnOnce() -> io::Result<T>) -> io::Result<T> {
        let path = plain(path);
        let unreadable = runs().iter().find_map(|run| match run.fault {
            Some(Fault::Unreadable(error)) if path.starts_with(&run.folder) => Some(error),
            _ => None,
        });
        if let Some(error) = unreadable {
            return Err(error.into());
        }
        act()
    }

    /// Runs `act`, unless a test has planted a fault at this operation.
    pub fn perform<T>(
        operation: Operation,
        path: &Path,
        act: impl FnOnce() -> io::Result<T>,
    ) -> io::Result<T> {
        let mut meanwhile = None;
        let path = plain(path);
        {
            let mut runs = runs();
            let innermost = runs
                .iter_mut()
                .rev()
                .filter(|run| !matches!(run.fault, Some(Fault::Unreadable(_))))
                .find(|run| path.starts_with(&run.folder));
            if let Some(run) = innermost {
                let number = run.seen;
                run.seen += 1;
                if number == run.at {
                    run.reached = Some((operation, path.clone()));
                    if run.is_whole_process {
                        eprintln!("[planted fault] {operation:?} {}", path.display());
                    }
                }
                if number >= run.at {
                    match &run.fault {
                        Some(Fault::Dies) if run.is_whole_process => std::process::exit(DIED),
                        Some(Fault::Dies) => return Err(refused("planted: the process died")),
                        Some(Fault::Fails) if number == run.at => {
                            return Err(refused("planted: the operation failed"));
                        }
                        Some(Fault::DiskFull) if operation.takes_space() => {
                            return Err(io::Error::from(io::ErrorKind::StorageFull));
                        }
                        Some(Fault::Meanwhile(_)) => meanwhile = run.fault.take(),
                        _ => {}
                    }
                }
            }
        }
        if let Some(Fault::Meanwhile(other_program)) = meanwhile {
            other_program();
        }
        act()
    }
}
