use std::ffi::CStr;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use machine_calls::disk::{Held, Volume};
use machine_calls::processes::Processes;

#[cfg(target_os = "macos")]
use agents_at_work::computer;

/// What clearing asks the computer it runs on, beside its files and Git.
pub(super) trait Computer: Send + Sync {
    fn volume(&self, path: &Path) -> io::Result<Volume>;
    /// What the disk gains when `folders` go, but for what is in `left_out`, those named `apart` by
    /// themselves too; `None` when `should_stop` says so, which hears of the bytes found so far.
    fn held_alone(
        &self,
        folders: &[PathBuf],
        left_out: &[PathBuf],
        apart: Option<&CStr>,
        should_stop: &dyn Fn(u64) -> bool,
    ) -> io::Result<Option<Held>>;
    fn processes(&self) -> &dyn Processes;
    /// Runs `work` on each of so many threads, behind what a person waits for, until all are done.
    fn on_utility_threads(&self, threads: usize, work: &(dyn Fn() + Sync));
}

#[cfg(not(target_os = "macos"))]
pub(super) fn this_computer() -> Option<Arc<dyn Computer>> {
    None
}

#[cfg(target_os = "macos")]
#[expect(clippy::unnecessary_wraps, reason = "another system has none")]
pub(super) fn this_computer() -> Option<Arc<dyn Computer>> {
    Some(Arc::new(ThisMac(computer::this_computer())))
}

#[cfg(target_os = "macos")]
struct ThisMac(Arc<dyn computer::Computer>);

#[cfg(target_os = "macos")]
impl Computer for ThisMac {
    fn volume(&self, path: &Path) -> io::Result<Volume> {
        machine_calls::disk::volume(path)
    }

    fn held_alone(
        &self,
        folders: &[PathBuf],
        left_out: &[PathBuf],
        apart: Option<&CStr>,
        should_stop: &dyn Fn(u64) -> bool,
    ) -> io::Result<Option<Held>> {
        machine_calls::disk::held_alone(folders, left_out, apart, should_stop)
    }

    fn processes(&self) -> &dyn Processes {
        &*self.0
    }

    fn on_utility_threads(&self, threads: usize, work: &(dyn Fn() + Sync)) {
        machine_calls::disk::on_utility_threads(threads, work);
    }
}
