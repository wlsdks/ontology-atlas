use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use machine_calls::disk::Volume;
use machine_calls::processes::Processes;

#[cfg(target_os = "macos")]
use super::super::process_signal;

/// What clearing asks the computer it runs on, beside its files and Git.
pub(super) trait Computer: Send + Sync {
    fn volume(&self, path: &Path) -> io::Result<Volume>;
    /// For each folder, the bytes the disk gains when it and all before it go; `None` when stopped.
    fn held_alone(
        &self,
        folders: &[PathBuf],
        should_stop: &dyn Fn() -> bool,
    ) -> io::Result<Option<Vec<u64>>>;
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
    let stops = process_signal::Stops::on_this_computer();
    Some(Arc::new(ThisMac(stops.computer)))
}

#[cfg(target_os = "macos")]
struct ThisMac(Arc<dyn process_signal::Computer>);

#[cfg(target_os = "macos")]
impl Computer for ThisMac {
    fn volume(&self, path: &Path) -> io::Result<Volume> {
        machine_calls::disk::volume(path)
    }

    fn held_alone(
        &self,
        folders: &[PathBuf],
        should_stop: &dyn Fn() -> bool,
    ) -> io::Result<Option<Vec<u64>>> {
        machine_calls::disk::held_alone(folders, should_stop)
    }

    fn processes(&self) -> &dyn Processes {
        &*self.0
    }

    fn on_utility_threads(&self, threads: usize, work: &(dyn Fn() + Sync)) {
        machine_calls::disk::on_utility_threads(threads, work);
    }
}
