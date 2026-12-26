//! What this crate asks of macOS, and the only place in it that may be `unsafe`.

use std::path::Path;

use installed_apps::InstalledApp;

pub(crate) mod installed_apps;
#[cfg(target_os = "macos")]
pub(crate) mod opening;
#[cfg(target_os = "macos")]
mod workspace;

/// The computer the apps are on. Each call may take a while, so none is made on the main thread.
pub(crate) trait Computer: Send + Sync {
    fn apps(&self) -> Vec<InstalledApp>;
    /// A PNG of 64 pixels each way.
    fn icon(&self, app: &Path) -> Option<Vec<u8>>;
    /// Starts it by its path, with what the person uses still in front.
    fn open_behind(&self, app: &Path) -> bool;
}

/// Where the hand is not offered.
pub(crate) struct NoComputer;

impl Computer for NoComputer {
    fn apps(&self) -> Vec<InstalledApp> {
        Vec::new()
    }

    fn icon(&self, _: &Path) -> Option<Vec<u8>> {
        None
    }

    fn open_behind(&self, _: &Path) -> bool {
        false
    }
}

#[cfg(target_os = "macos")]
pub(crate) struct ThisMac;

#[cfg(target_os = "macos")]
impl Computer for ThisMac {
    fn apps(&self) -> Vec<InstalledApp> {
        workspace::apps()
    }

    fn icon(&self, app: &Path) -> Option<Vec<u8>> {
        workspace::icon(app)
    }

    fn open_behind(&self, app: &Path) -> bool {
        opening::open_behind(app)
    }
}
