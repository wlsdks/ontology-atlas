use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use machine_calls::disk::Volume;
use machine_calls::processes::Processes;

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
    /// Runs `work` behind everything else that runs.
    fn in_the_background(&self, work: &mut dyn FnMut());
}

#[cfg(not(target_os = "macos"))]
pub(super) fn this_computer() -> Option<Arc<dyn Computer>> {
    None
}

#[cfg(target_os = "macos")]
#[expect(clippy::unnecessary_wraps, reason = "another system has none")]
pub(super) fn this_computer() -> Option<Arc<dyn Computer>> {
    let (processes, _) = super::super::process_signal::this_computer();
    Some(Arc::new(ThisMac(processes)))
}

#[cfg(target_os = "macos")]
struct ThisMac<P>(P);

#[cfg(target_os = "macos")]
impl<P: Processes + Send + Sync> Computer for ThisMac<P> {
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
        &self.0
    }

    fn in_the_background(&self, work: &mut dyn FnMut()) {
        machine_calls::disk::in_the_background(work);
    }
}
