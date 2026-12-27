//! What of the person's choices is kept as an item of a keychain and in no file, which any program of the
//! account can write: an agent could so pick an app for itself, or turn on what the person turned off.

use crate::picks::NotRead;

#[cfg(any(target_os = "macos", test))]
pub(crate) mod keychain;
#[cfg(any(target_os = "macos", test))]
pub(crate) mod place;

/// Whether this build keeps the items in memory. The app refuses to build for release with it.
pub const PICKS_STAND_IN: bool = cfg!(any(test, feature = "test-hooks"));

/// Where one text is kept.
pub(crate) trait KeptItem: Send + Sync {
    /// `None` without an item.
    fn text(&self) -> Result<Option<String>, NotRead>;
    fn write(&self, text: &str) -> Result<(), NotWritten>;
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct NotWritten;

/// Without a keychain, as where the hand is not offered.
pub(crate) struct NoItem;

impl KeptItem for NoItem {
    fn text(&self) -> Result<Option<String>, NotRead> {
        Ok(None)
    }

    fn write(&self, _: &str) -> Result<(), NotWritten> {
        Err(NotWritten)
    }
}
