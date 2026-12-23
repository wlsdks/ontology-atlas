use std::path::PathBuf;

use serde::Deserialize;

use super::unread::Unread;

/// The repository a caller names. Its folder is reached only through its grant, which is asked
/// when a read runs and never while the input decodes: decoding runs on the main thread, where a
/// folder on a drive that does not answer would freeze the window.
#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub(crate) struct AskedRepository(String);

impl AskedRepository {
    /// The repository the page chose, or the one its open vault lives in; both are source grants.
    pub(super) fn granted(&self) -> Result<PathBuf, Unread> {
        crate::canonical_source_root(&self.0).map_err(|reason| {
            if reason == "source-root-not-granted" {
                Unread::Ungranted
            } else {
                Unread::Unreadable
            }
        })
    }
}

impl From<String> for AskedRepository {
    fn from(path: String) -> Self {
        Self(path)
    }
}
