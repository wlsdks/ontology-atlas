//! What this crate asks of macOS, and the only place in it that may be `unsafe`.

#[cfg(target_os = "macos")]
use objc2_foundation::{NSOperatingSystemVersion, NSProcessInfo};
use std::path::Path;

use installed_apps::{InstalledApp, Signature};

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
    /// `None` for an app that is not signed, or whose signature is broken.
    fn signature(&self, app: &Path) -> Option<Signature>;
    /// Starts it by its path, with what the person uses still in front.
    fn open_behind(&self, app: &Path) -> bool;
    /// The page of System Settings that lists what may reach other apps.
    fn open_permission_page(&self) -> bool;
    /// Whether the person adds a program to that list. Before macOS 27.3 it is there once it asked, and they
    /// switch it on.
    fn is_list_added_to(&self) -> bool;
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

    fn signature(&self, _: &Path) -> Option<Signature> {
        None
    }

    fn open_behind(&self, _: &Path) -> bool {
        false
    }

    fn open_permission_page(&self) -> bool {
        false
    }

    fn is_list_added_to(&self) -> bool {
        false
    }
}

#[cfg(target_os = "macos")]
const LIST_IS_ADDED_TO_SINCE: NSOperatingSystemVersion = NSOperatingSystemVersion {
    majorVersion: 27,
    minorVersion: 3,
    patchVersion: 0,
};

#[cfg(target_os = "macos")]
pub(crate) struct ThisMac;

#[cfg(target_os = "macos")]
impl Computer for ThisMac {
    fn apps(&self) -> Vec<InstalledApp> {
        workspace::apps()
    }

    fn icon(&self, app: &Path) -> Option<Vec<u8>> {
        machine_calls::app_bundle::icon(app)
    }

    fn signature(&self, app: &Path) -> Option<Signature> {
        let signed = machine_calls::signed_app::signed_app(app)?;
        Some(Signature {
            requirement: signed.requirement,
            has_known_signer: signed.has_known_signer,
        })
    }

    fn open_behind(&self, app: &Path) -> bool {
        opening::open_behind(app)
    }

    fn open_permission_page(&self) -> bool {
        opening::open_permission_page()
    }

    fn is_list_added_to(&self) -> bool {
        NSProcessInfo::processInfo().isOperatingSystemAtLeastVersion(LIST_IS_ADDED_TO_SINCE)
    }
}
