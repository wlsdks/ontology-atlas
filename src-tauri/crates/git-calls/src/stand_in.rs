//! The Git a test puts in place of the computer's: both ways are compiled always, and one constant says
//! whether the other is ever looked for.

use std::cell::RefCell;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::time::Duration;

/// Whether this build starts the Git a test names, for the threads that named one. No build that ships
/// does: the app does not compile in release, and does not start in debug, with it.
pub const GIT_STANDS_IN: bool = cfg!(any(test, feature = "test-hooks"));

#[derive(Clone)]
pub(crate) struct Installed {
    folder: PathBuf,
    deadline: Duration,
}

thread_local! { static INSTALLED: RefCell<Option<Installed>> = const { RefCell::new(None) }; }

impl Installed {
    /// For a thread that one with this Git asks to read beside it.
    pub(crate) fn also_here(self) -> Guard {
        install(&self.folder, self.deadline)
    }
}

pub(crate) fn installed() -> Option<Installed> {
    if !GIT_STANDS_IN {
        return None;
    }
    INSTALLED.with_borrow(Clone::clone)
}

pub struct Guard;

impl Drop for Guard {
    fn drop(&mut self) {
        INSTALLED.with_borrow_mut(|installed| *installed = None);
    }
}

/// Until the guard drops, this thread's Git programs are looked up in `folder` first, and a
/// local read ends at `deadline`.
pub fn install(folder: &Path, deadline: Duration) -> Guard {
    INSTALLED.with_borrow_mut(|installed| {
        *installed = Some(Installed {
            folder: folder.to_path_buf(),
            deadline,
        });
    });
    Guard
}

pub(crate) fn search_path() -> Option<OsString> {
    if !GIT_STANDS_IN {
        return None;
    }
    let folder = INSTALLED.with_borrow(|installed| installed.as_ref().map(|i| i.folder.clone()))?;
    let inherited = std::env::var_os("PATH").unwrap_or_default();
    let folders = std::iter::once(folder).chain(std::env::split_paths(&inherited));
    std::env::join_paths(folders).ok()
}

pub(crate) fn deadline() -> Option<Duration> {
    if !GIT_STANDS_IN {
        return None;
    }
    INSTALLED.with_borrow(|installed| installed.as_ref().map(|i| i.deadline))
}
