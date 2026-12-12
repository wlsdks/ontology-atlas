//! The folder one read's trial merges write their objects into. It is removed when the read ends,
//! however it ends; one a killed app left behind is removed by a later read.

use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

const NAME: &str = "harness-conflicts";
/// A read is stopped long before this, so an older folder belongs to none.
const LEFT_BEHIND: Duration = Duration::from_secs(10 * 60);

pub(super) struct TrialFolder(PathBuf);

impl TrialFolder {
    /// A new empty folder below `app_folder`.
    pub(super) fn new(app_folder: &Path) -> io::Result<Self> {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let all = app_folder.join(NAME);
        std::fs::create_dir_all(&all)?;
        remove_left_behind(&all);
        let serial = NEXT.fetch_add(1, Ordering::Relaxed);
        let folder = all.join(format!("{}-{serial}", std::process::id()));
        // A name another app with this process number left behind.
        let _ = std::fs::remove_dir_all(&folder);
        std::fs::create_dir(&folder)?;
        Ok(Self(folder))
    }

    pub(super) fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for TrialFolder {
    fn drop(&mut self) {
        if let Err(error) = std::fs::remove_dir_all(&self.0) {
            log::warn!("harness conflicts: trial folder not removed: {error}");
        }
    }
}

fn remove_left_behind(all: &Path) {
    for entry in std::fs::read_dir(all).into_iter().flatten().flatten() {
        let age = entry
            .metadata()
            .and_then(|metadata| metadata.modified())
            .ok()
            .and_then(|modified| modified.elapsed().ok());
        if age.is_some_and(|age| age > LEFT_BEHIND) {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}
